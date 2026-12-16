import os from 'os';
import path from 'path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

function detectDevLanUrl(port) {
  const interfaces = os.networkInterfaces();
  const candidates = [];

  for (const [name, addrs] of Object.entries(interfaces)) {
    for (const addr of addrs || []) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      if (addr.address.startsWith('169.254.')) continue;

      const isWifi = /wi-?fi|wlan|wireless/i.test(name);
      const isVirtual =
        /vethernet|wsl|hyper-v|virtual|vbox|vmware|docker/i.test(name) ||
        /^0a:00:27:/i.test(addr.mac || '');

      const priority = isWifi ? 1 : !isVirtual ? 2 : 3;
      candidates.push({ address: addr.address, priority });
    }
  }

  candidates.sort((a, b) => a.priority - b.priority);
  return candidates[0] ? `http://${candidates[0].address}:${port}` : '';
}

// https://vite.dev/config/
export default defineConfig(({ command }) => {
  const portArgIdx = process.argv.indexOf('--port');
  const port =
    (portArgIdx !== -1 && process.argv[portArgIdx + 1]) ||
    process.env.PORT ||
    '5173';

  return {
    plugins: [react()],
    define: {
      'import.meta.env.VITE_DEV_LAN_URL': JSON.stringify(
        command === 'serve' ? detectDevLanUrl(port) : ''
      ),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
  };
});
