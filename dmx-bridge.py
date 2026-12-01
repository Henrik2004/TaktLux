"""
Cross-Platform USB-DMX Bridge for TaktLux.
  - Windows: Zero-dependency Win32 kernel32.dll serial driver (no pip packages required)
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

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

    GENERIC_READ = 0x80000000
    GENERIC_WRITE = 0x40000000
    OPEN_EXISTING = 3
    INVALID_HANDLE_VALUE = ctypes.c_void_p(-1).value

    NOPARITY = 0
    ONESTOPBIT = 0
    TWOSTOPBITS = 2
    CLRRTS = 4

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
    kernel32.SetCommBreak.argtypes = [wintypes.HANDLE]
    kernel32.ClearCommBreak.argtypes = [wintypes.HANDLE]
    kernel32.EscapeCommFunction.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    kernel32.WriteFile.argtypes = [
        wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD,
        ctypes.POINTER(wintypes.DWORD), ctypes.c_void_p,
    ]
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


def list_serial_ports():
    if IS_WINDOWS:
        buf_size = 65536
        buf = ctypes.create_unicode_buffer(buf_size)
        length = kernel32.QueryDosDeviceW(None, buf, buf_size)
        if length == 0:
            return []
        raw = buf[:length]
        ports = []
        for name in raw.split("\0"):
            if name.upper().startswith("COM") and name[3:].isdigit():
                ports.append(name.upper())
        ports.sort(key=lambda p: int(p[3:]))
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


class DMXBridge:
    def __init__(self):
        self.lock = threading.Lock()
        self.handle = None  # Win32 HANDLE or pyserial Serial instance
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
                    if IS_WINDOWS:
                        kernel32.CloseHandle(self.handle)
                    else:
                        self.handle.close()
                except Exception:
                    pass
                self.handle = None
            self.port = None
            self.last_error = None

    def open(self, port, protocol="open_dmx"):
        self.close()
        if not port:
            return False, "Kein serieller Port angegeben"

        if IS_WINDOWS:
            return self._open_win32(port, protocol)
        return self._open_posix(port, protocol)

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
        kernel32.EscapeCommFunction(h, CLRRTS)

        with self.lock:
            self.handle = h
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

    def _tx_loop(self):
        while self.running:
            with self.lock:
                h = self.handle
                proto = self.protocol
                data = bytes(self.universe)
            if h is None:
                time.sleep(0.05)
                continue

            try:
                if IS_WINDOWS:
                    if proto == "enttec_pro":
                        ok = self._write_win32(h, build_enttec_pro_packet(data))
                    else:
                        kernel32.SetCommBreak(h)
                        time.sleep(0.00015)
                        kernel32.ClearCommBreak(h)
                        time.sleep(0.00002)
                        ok = self._write_win32(h, b"\x00" + data)
                    if not ok:
                        err = ctypes.get_last_error()
                        raise OSError(f"WriteFile Fehler (WinError {err})")
                else:
                    if proto == "enttec_pro":
                        h.write(build_enttec_pro_packet(data))
                    else:
                        h.break_condition = True
                        time.sleep(0.00015)
                        h.break_condition = False
                        time.sleep(0.00002)
                        h.write(b"\x00" + data)
                    h.flush()

                self.frames_sent += 1
            except Exception as ex:
                self.last_error = str(ex)
                emit({"evt": "error", "message": self.last_error})
                self.close()

            time.sleep(0.028)  # ~35 Hz DMX refresh rate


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
