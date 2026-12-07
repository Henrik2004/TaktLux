/**
 * TAKTLUX — DJ Light & Visual Controller Backend Entry Point
 * Delegates to the modular TypeScript server under src/server/index.ts.
 */

'use strict';

import('./src/server/index.ts').catch((err) => {
  console.error('[server] startup failed:', err);
  process.exit(1);
});
