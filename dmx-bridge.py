"""
Cross-Platform USB-DMX Bridge for TaktLux.
  - Windows: Zero-dependency native FTDI D2XX (ftd2xx.dll) + Win32 kernel32.dll fallback (no pip packages required)
  - macOS / Linux: POSIX port scan (/dev/cu.usbserial*, /dev/ttyUSB*, /dev/ttyACM*) + pyserial backend

Supports:
  - Enttec Open DMX / generic FTDI RS485 USB-DMX adapters (250000 baud, 8N2 + DMX Break)
  - Enttec DMX USB Pro (framed Label 6 packets, 57600 baud, 8N1)

Communicates with server.js via newline-delimited JSON on stdin/stdout.
"""

import base64
import glob
import json
import sys
import threading
import time

IS_WINDOWS = sys.platform == "win32"

if IS_WINDOWS:
    import ctypes
    from ctypes import wintypes
    try:
        import winreg
    except Exception:
        winreg = None

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

    GENERIC_READ = 0x80000000
    GENERIC_WRITE = 0x40000000
    OPEN_EXISTING = 3
    INVALID_HANDLE_VALUE = ctypes.c_void_p(-1).value

    NOPARITY = 0
    ONESTOPBIT = 0
    TWOSTOPBITS = 2
    CLRRTS = 4
    CLRDTR = 6
    PURGE_TXABORT = 0x0001
    PURGE_RXABORT = 0x0002
    PURGE_TXCLEAR = 0x0004
    PURGE_RXCLEAR = 0x0008
    THREAD_PRIORITY_HIGHEST = 2

    try:
        winmm = ctypes.WinDLL("winmm")
        winmm.timeBeginPeriod.argtypes = [wintypes.UINT]
        winmm.timeEndPeriod.argtypes = [wintypes.UINT]
    except Exception:
        winmm = None

    try:
        ftd2xx = ctypes.WinDLL("ftd2xx")
        ftd2xx.FT_CreateDeviceInfoList.argtypes = [ctypes.POINTER(ctypes.c_ulong)]
        ftd2xx.FT_CreateDeviceInfoList.restype = ctypes.c_ulong
        ftd2xx.FT_Open.argtypes = [ctypes.c_int, ctypes.POINTER(ctypes.c_void_p)]
        ftd2xx.FT_Open.restype = ctypes.c_ulong
        ftd2xx.FT_Close.argtypes = [ctypes.c_void_p]
        ftd2xx.FT_Close.restype = ctypes.c_ulong
        ftd2xx.FT_GetComPortNumber.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_long)]
        ftd2xx.FT_GetComPortNumber.restype = ctypes.c_ulong
        ftd2xx.FT_ResetDevice.argtypes = [ctypes.c_void_p]
        ftd2xx.FT_ResetDevice.restype = ctypes.c_ulong
        ftd2xx.FT_SetDivisor.argtypes = [ctypes.c_void_p, ctypes.c_ushort]
        ftd2xx.FT_SetDivisor.restype = ctypes.c_ulong
        ftd2xx.FT_SetBaudRate.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
        ftd2xx.FT_SetBaudRate.restype = ctypes.c_ulong
        ftd2xx.FT_SetDataCharacteristics.argtypes = [
            ctypes.c_void_p, ctypes.c_ubyte, ctypes.c_ubyte, ctypes.c_ubyte,
        ]
        ftd2xx.FT_SetDataCharacteristics.restype = ctypes.c_ulong
        ftd2xx.FT_SetFlowControl.argtypes = [
            ctypes.c_void_p, ctypes.c_ushort, ctypes.c_ubyte, ctypes.c_ubyte,
        ]
        ftd2xx.FT_SetFlowControl.restype = ctypes.c_ulong
        ftd2xx.FT_SetChars.argtypes = [
            ctypes.c_void_p, ctypes.c_ubyte, ctypes.c_ubyte, ctypes.c_ubyte, ctypes.c_ubyte,
        ]
        ftd2xx.FT_SetChars.restype = ctypes.c_ulong
        ftd2xx.FT_SetLatencyTimer.argtypes = [ctypes.c_void_p, ctypes.c_ubyte]
        ftd2xx.FT_SetLatencyTimer.restype = ctypes.c_ulong
        ftd2xx.FT_SetTimeouts.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_ulong]
        ftd2xx.FT_SetTimeouts.restype = ctypes.c_ulong
        ftd2xx.FT_ClrRts.argtypes = [ctypes.c_void_p]
        ftd2xx.FT_ClrRts.restype = ctypes.c_ulong
        ftd2xx.FT_Purge.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
        ftd2xx.FT_Purge.restype = ctypes.c_ulong
        ftd2xx.FT_SetBreakOn.argtypes = [ctypes.c_void_p]
        ftd2xx.FT_SetBreakOn.restype = ctypes.c_ulong
        ftd2xx.FT_SetBreakOff.argtypes = [ctypes.c_void_p]
        ftd2xx.FT_SetBreakOff.restype = ctypes.c_ulong
        ftd2xx.FT_Write.argtypes = [
            ctypes.c_void_p, ctypes.c_void_p, ctypes.c_ulong, ctypes.POINTER(ctypes.c_ulong),
        ]
        ftd2xx.FT_Write.restype = ctypes.c_ulong
        ftd2xx.FT_GetStatus.argtypes = [
            ctypes.c_void_p,
            ctypes.POINTER(ctypes.c_ulong),
            ctypes.POINTER(ctypes.c_ulong),
            ctypes.POINTER(ctypes.c_ulong),
        ]
        ftd2xx.FT_GetStatus.restype = ctypes.c_ulong
    except Exception:
        ftd2xx = None

    class DCB(ctypes.Structure):
        _fields_ = [
            ("DCBlength", wintypes.DWORD),
            ("BaudRate", wintypes.DWORD),
            ("fFlags", wintypes.DWORD),
            ("wReserved", wintypes.WORD),
            ("XonLim", wintypes.WORD),
            ("XoffLim", wintypes.WORD),
            ("ByteSize", wintypes.BYTE),
            ("Parity", wintypes.BYTE),
            ("StopBits", wintypes.BYTE),
            ("XonChar", ctypes.c_char),
            ("XoffChar", ctypes.c_char),
            ("ErrorChar", ctypes.c_char),
            ("EofChar", ctypes.c_char),
            ("EvtChar", ctypes.c_char),
            ("wReserved1", wintypes.WORD),
        ]

    class COMMTIMEOUTS(ctypes.Structure):
        _fields_ = [
            ("ReadIntervalTimeout", wintypes.DWORD),
            ("ReadTotalTimeoutMultiplier", wintypes.DWORD),
            ("ReadTotalTimeoutConstant", wintypes.DWORD),
            ("WriteTotalTimeoutMultiplier", wintypes.DWORD),
            ("WriteTotalTimeoutConstant", wintypes.DWORD),
        ]

    kernel32.CreateFileW.argtypes = [
        wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD,
        ctypes.c_void_p, wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE,
    ]
    kernel32.CreateFileW.restype = wintypes.HANDLE
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel32.GetCommState.argtypes = [wintypes.HANDLE, ctypes.POINTER(DCB)]
    kernel32.SetCommState.argtypes = [wintypes.HANDLE, ctypes.POINTER(DCB)]
    kernel32.SetCommTimeouts.argtypes = [wintypes.HANDLE, ctypes.POINTER(COMMTIMEOUTS)]
    kernel32.SetupComm.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.DWORD]
    kernel32.PurgeComm.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    kernel32.SetCommBreak.argtypes = [wintypes.HANDLE]
    kernel32.ClearCommBreak.argtypes = [wintypes.HANDLE]
    kernel32.EscapeCommFunction.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    kernel32.WriteFile.argtypes = [
        wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD,
        ctypes.POINTER(wintypes.DWORD), ctypes.c_void_p,
    ]
    kernel32.GetCurrentThread.restype = wintypes.HANDLE
    kernel32.SetThreadPriority.argtypes = [wintypes.HANDLE, ctypes.c_int]
    kernel32.SetThreadPriority.restype = wintypes.BOOL
    kernel32.QueryDosDeviceW.argtypes = [wintypes.LPCWSTR, wintypes.LPWSTR, wintypes.DWORD]
    kernel32.QueryDosDeviceW.restype = wintypes.DWORD
else:
    try:
        import serial  # type: ignore
        import serial.tools.list_ports  # type: ignore
        HAS_PYSERIAL = True
    except Exception:
        serial = None
        HAS_PYSERIAL = False


def emit(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()


def _list_windows_registry_ports():
    if winreg is None:
        return []
    found = []
    try:
        with winreg.OpenKey(
            winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DEVICEMAP\SERIALCOMM"
        ) as key:
            idx = 0
            while True:
                try:
                    _, val, _ = winreg.EnumValue(key, idx)
                    idx += 1
                except OSError:
                    break
                if isinstance(val, str):
                    name = val.strip().upper()
                    if name.startswith("COM") and name[3:].isdigit():
                        found.append(name)
    except Exception:
        pass
    return found


def _list_windows_dos_ports():
    ERROR_INSUFFICIENT_BUFFER = 122
    for buf_size in (65536, 262144, 1048576):
        buf = ctypes.create_unicode_buffer(buf_size)
        length = kernel32.QueryDosDeviceW(None, buf, buf_size)
        if length == 0:
            if ctypes.get_last_error() == ERROR_INSUFFICIENT_BUFFER:
                continue
            return []
        raw = buf[:length]
        found = []
        for name in raw.split("\0"):
            up = name.upper()
            if up.startswith("COM") and up[3:].isdigit():
                found.append(up)
        return found
    return []


def list_serial_ports():
    if IS_WINDOWS:
        com_ports = set(_list_windows_registry_ports())
        com_ports.update(_list_windows_dos_ports())
        ports = sorted(com_ports, key=lambda p: int(p[3:]))
        if not ports and ftd2xx is not None:
            try:
                num_devs = ctypes.c_ulong(0)
                if ftd2xx.FT_CreateDeviceInfoList(ctypes.byref(num_devs)) == 0 and num_devs.value > 0:
                    ports = [f"FTDI:{idx}" for idx in range(num_devs.value)]
            except Exception:
                pass
        return ports

    found = set()
    if HAS_PYSERIAL:
        try:
            for p in serial.tools.list_ports.comports():
                if p.device:
                    found.add(p.device)
        except Exception:
            pass

    patterns = (
        "/dev/cu.usbserial*",
        "/dev/tty.usbserial*",
        "/dev/cu.usbmodem*",
        "/dev/ttyUSB*",
        "/dev/ttyACM*",
    )
    for pat in patterns:
        for dev in glob.glob(pat):
            found.add(dev)
    return sorted(found)


def build_enttec_pro_packet(data_512):
    """Label 6 = Output Only Send DMX Packet Request (Start Code 0x00 + 512 ch)."""
    dmx_len = 513
    return (
        bytes([0x7E, 0x06, dmx_len & 0xFF, (dmx_len >> 8) & 0xFF, 0x00])
        + data_512[:512]
        + bytes([0xE7])
    )


def _busy_wait_us(microseconds):
    """High-precision sub-millisecond busy-wait for DMX512-A BREAK & MAB timing."""
    target = time.perf_counter() + (microseconds / 1_000_000.0)
    while time.perf_counter() < target:
        pass


class DMXBridge:
    def __init__(self):
        self.lock = threading.Lock()
        self.handle = None  # Win32 HANDLE, FTDI D2XX handle, or pyserial Serial instance
        self.backend = None  # "ftd2xx", "win32", or "posix"
        self.port = None
        self.protocol = "open_dmx"
        self.universe = bytearray(512)
        self.running = True
        self.frames_sent = 0
        self.last_error = None
        self.thread = threading.Thread(target=self._tx_loop, daemon=True)
        self.thread.start()

    def close(self):
        with self.lock:
            if self.handle is not None:
                try:
                    if IS_WINDOWS and self.backend == "ftd2xx" and ftd2xx is not None:
                        ftd2xx.FT_Close(self.handle)
                    elif IS_WINDOWS:
                        kernel32.CloseHandle(self.handle)
                    else:
                        self.handle.close()
                except Exception:
                    pass
                self.handle = None
            self.backend = None
            self.port = None
            self.last_error = None

    def open(self, port, protocol="open_dmx"):
        self.close()
        if not port:
            return False, "Kein serieller Port angegeben"

        if IS_WINDOWS:
            if protocol != "enttec_pro" and ftd2xx is not None:
                ok, msg = self._open_ftd2xx(port, protocol)
                if ok:
                    return True, msg
            return self._open_win32(port, protocol)
        return self._open_posix(port, protocol)

    def _open_ftd2xx(self, port, protocol):
        """
        Native FTDI D2XX driver path (Enttec Open DMX / DSD TECH SH-RS09B / FT232R).
        Bypasses Windows VCP 16ms latency & serial IRP jitter — identical to QLC+ & Enttec.
        """
        try:
            num_devs = ctypes.c_ulong(0)
            if ftd2xx.FT_CreateDeviceInfoList(ctypes.byref(num_devs)) != 0 or num_devs.value == 0:
                return False, "Kein FTDI D2XX Gerät gefunden"

            target_port = str(port).strip().upper()
            chosen_handle = None
            if target_port.startswith("FTDI:") and target_port[5:].isdigit():
                idx = int(target_port[5:])
                h = ctypes.c_void_p()
                if 0 <= idx < num_devs.value and ftd2xx.FT_Open(idx, ctypes.byref(h)) == 0:
                    chosen_handle = h
            else:
                for idx in range(num_devs.value):
                    h = ctypes.c_void_p()
                    if ftd2xx.FT_Open(idx, ctypes.byref(h)) != 0:
                        continue
                    com_num = ctypes.c_long(-1)
                    rc_com = ftd2xx.FT_GetComPortNumber(h, ctypes.byref(com_num))
                    if rc_com == 0 and com_num.value > 0 and f"COM{com_num.value}" == target_port:
                        chosen_handle = h
                        break
                    if num_devs.value == 1 and (rc_com != 0 or com_num.value <= 0):
                        chosen_handle = h
                        break
                    ftd2xx.FT_Close(h)

            if chosen_handle is None:
                return False, f"{target_port} ist kein FTDI D2XX Gerät"

            h = chosen_handle
            ftd2xx.FT_ResetDevice(h)
            ftd2xx.FT_SetDivisor(h, 12)  # 3,000,000 / 12 = exact 250,000 baud
            ftd2xx.FT_SetBaudRate(h, 250000)
            if ftd2xx.FT_SetDataCharacteristics(h, 8, 2, 0) != 0:  # 8N2
                ftd2xx.FT_Close(h)
                return False, "FTDI SetDataCharacteristics fehlgeschlagen"
            ftd2xx.FT_SetFlowControl(h, 0x0000, 0, 0)
            ftd2xx.FT_SetChars(h, 0, 0, 0, 0)
            ftd2xx.FT_SetLatencyTimer(h, 2)  # Drop default 16ms -> 2ms!
            ftd2xx.FT_SetTimeouts(h, 100, 100)
            ftd2xx.FT_ClrRts(h)  # RS-485 TX enable (do not toggle DTR)
            ftd2xx.FT_Purge(h, 3)  # Purge RX + TX

            with self.lock:
                self.handle = h
                self.backend = "ftd2xx"
                self.port = port
                self.protocol = protocol
                self.frames_sent = 0
                self.last_error = None
            return True, f"Verbunden mit {port} ({protocol} • FTDI D2XX 25Hz)"
        except Exception as ex:
            return False, f"FTDI D2XX Fehler: {ex}"

    def _open_win32(self, port, protocol):
        dev_path = f"\\\\.\\{port}"
        h = kernel32.CreateFileW(
            dev_path, GENERIC_READ | GENERIC_WRITE, 0, None, OPEN_EXISTING, 0, None
        )
        if h == INVALID_HANDLE_VALUE:
            err = ctypes.get_last_error()
            return False, f"COM-Port {port} konnte nicht geöffnet werden (WinError {err})"

        dcb = DCB()
        dcb.DCBlength = ctypes.sizeof(DCB)
        if not kernel32.GetCommState(h, ctypes.byref(dcb)):
            kernel32.CloseHandle(h)
            return False, "GetCommState fehlgeschlagen"

        if protocol == "enttec_pro":
            dcb.BaudRate = 57600
            dcb.ByteSize = 8
            dcb.Parity = NOPARITY
            dcb.StopBits = ONESTOPBIT
        else:
            dcb.BaudRate = 250000
            dcb.ByteSize = 8
            dcb.Parity = NOPARITY
            dcb.StopBits = TWOSTOPBITS

        dcb.fFlags = 0x0001  # fBinary = 1, no flow control
        if not kernel32.SetCommState(h, ctypes.byref(dcb)):
            err = ctypes.get_last_error()
            kernel32.CloseHandle(h)
            return False, f"SetCommState fehlgeschlagen (WinError {err})"

        timeouts = COMMTIMEOUTS(10, 0, 50, 0, 100)
        kernel32.SetCommTimeouts(h, ctypes.byref(timeouts))
        kernel32.SetupComm(h, 4096, 4096)
        kernel32.PurgeComm(
            h, PURGE_TXABORT | PURGE_RXABORT | PURGE_TXCLEAR | PURGE_RXCLEAR
        )
        kernel32.EscapeCommFunction(h, CLRRTS)

        with self.lock:
            self.handle = h
            self.backend = "win32"
            self.port = port
            self.protocol = protocol
            self.frames_sent = 0
            self.last_error = None
        return True, f"Verbunden mit {port} ({protocol})"

    def _open_posix(self, port, protocol):
        if not HAS_PYSERIAL:
            return (
                False,
                "macOS/Linux USB-DMX benötigt pyserial — installiere mit: pip install pyserial",
            )
        try:
            if protocol == "enttec_pro":
                ser = serial.Serial(
                    port=port,
                    baudrate=57600,
                    bytesize=serial.EIGHTBITS,
                    parity=serial.PARITY_NONE,
                    stopbits=serial.STOPBITS_ONE,
                    timeout=0.05,
                    write_timeout=0.1,
                )
            else:
                ser = serial.Serial(
                    port=port,
                    baudrate=250000,
                    bytesize=serial.EIGHTBITS,
                    parity=serial.PARITY_NONE,
                    stopbits=serial.STOPBITS_TWO,
                    timeout=0.05,
                    write_timeout=0.1,
                )
                try:
                    ser.rts = False
                except Exception:
                    pass
        except Exception as ex:
            return False, f"Port {port} konnte nicht geöffnet werden: {ex}"

        with self.lock:
            self.handle = ser
            self.backend = "posix"
            self.port = port
            self.protocol = protocol
            self.frames_sent = 0
            self.last_error = None
        return True, f"Verbunden mit {port} ({protocol})"

    def set_frame(self, raw_bytes):
        with self.lock:
            n = min(512, len(raw_bytes))
            self.universe[:n] = raw_bytes[:n]

    def _write_win32(self, h, payload):
        written = wintypes.DWORD(0)
        ok = kernel32.WriteFile(h, payload, len(payload), ctypes.byref(written), None)
        return bool(ok) and written.value == len(payload)

    def _sleep_until(self, target):
        """Sleep cleanly until perf_counter() target without any USB polling traffic."""
        rem = target - time.perf_counter()
        if rem > 0.002:
            time.sleep(rem - 0.001)
        while time.perf_counter() < target:
            pass

    def _tx_loop(self):
        if IS_WINDOWS:
            try:
                kernel32.SetThreadPriority(
                    kernel32.GetCurrentThread(), THREAD_PRIORITY_HIGHEST
                )
            except Exception:
                pass
            if winmm is not None:
                try:
                    winmm.timeBeginPeriod(1)
                except Exception:
                    pass

        try:
            while self.running:
                with self.lock:
                    h = self.handle
                    backend = self.backend
                    proto = self.protocol
                    data = bytes(self.universe)
                if h is None:
                    time.sleep(0.05)
                    continue

                try:
                    t_frame = time.perf_counter()
                    if IS_WINDOWS and backend == "ftd2xx":
                        # Native FTDI D2XX Open DMX (official Enttec / QLC+ 25 Hz loop — zero USB polling!)
                        if ftd2xx.FT_SetBreakOn(h) != 0:
                            raise OSError("FT_SetBreakOn fehlgeschlagen")
                        _busy_wait_us(200)  # DMX512-A BREAK (>= 88us)
                        if ftd2xx.FT_SetBreakOff(h) != 0:
                            raise OSError("FT_SetBreakOff fehlgeschlagen")
                        _busy_wait_us(30)   # DMX512-A MAB (>= 8us)
                        payload = b"\x00" + data
                        written = ctypes.c_ulong(0)
                        rc = ftd2xx.FT_Write(h, payload, len(payload), ctypes.byref(written))
                        if rc != 0 or written.value != len(payload):
                            raise OSError(f"FT_Write Fehler (FT_STATUS {rc})")
                        # 513 bytes @ 250k 8N2 = 22.57ms wire time -> 40ms frame (25 Hz) leaves ~15ms clean idle!
                        self._sleep_until(t_frame + 0.040)
                    elif IS_WINDOWS:
                        if proto == "enttec_pro":
                            ok = self._write_win32(h, build_enttec_pro_packet(data))
                            if not ok:
                                err = ctypes.get_last_error()
                                raise OSError(f"WriteFile Fehler (WinError {err})")
                            time.sleep(0.030)
                        else:
                            kernel32.SetCommBreak(h)
                            _busy_wait_us(200)
                            kernel32.ClearCommBreak(h)
                            _busy_wait_us(30)
                            ok = self._write_win32(h, b"\x00" + data)
                            if not ok:
                                err = ctypes.get_last_error()
                                raise OSError(f"WriteFile Fehler (WinError {err})")
                            self._sleep_until(t_frame + 0.040)
                    else:
                        if proto == "enttec_pro":
                            h.write(build_enttec_pro_packet(data))
                            h.flush()
                            time.sleep(0.030)
                        else:
                            h.break_condition = True
                            _busy_wait_us(176)
                            h.break_condition = False
                            _busy_wait_us(24)
                            t_write = time.perf_counter()
                            h.write(b"\x00" + data)
                            h.flush()
                            rem = 0.034 - (time.perf_counter() - t_write)
                            if rem > 0:
                                time.sleep(rem)

                    self.frames_sent += 1
                except Exception as ex:
                    self.last_error = str(ex)
                    emit({"evt": "error", "message": self.last_error})
                    self.close()
        finally:
            if IS_WINDOWS and winmm is not None:
                try:
                    winmm.timeEndPeriod(1)
                except Exception:
                    pass


def main():
    bridge = DMXBridge()
    emit({
        "evt": "ready",
        "platform": sys.platform,
        "ports": list_serial_ports(),
    })
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except Exception:
            continue
        cmd = msg.get("cmd")
        if cmd == "ports":
            emit({"evt": "ports", "ports": list_serial_ports()})
        elif cmd == "open":
            ok, info = bridge.open(msg.get("port", ""), msg.get("protocol", "open_dmx"))
            emit({
                "evt": "status",
                "connected": ok,
                "port": bridge.port,
                "protocol": bridge.protocol,
                "message": info,
            })
        elif cmd == "close":
            bridge.close()
            emit({"evt": "status", "connected": False, "port": None, "message": "Getrennt"})
        elif cmd == "frame":
            b64 = msg.get("dmx", "")
            if b64:
                try:
                    bridge.set_frame(base64.b64decode(b64))
                except Exception:
                    pass
        elif cmd == "quit":
            break
    bridge.running = False
    bridge.close()


if __name__ == "__main__":
    main()
