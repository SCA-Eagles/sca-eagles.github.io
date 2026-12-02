import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
  testDir:'./tests/browser',timeout:45000,workers:1,
  use:{baseURL:'http://127.0.0.1:4173'},
  projects:[{name:'desktop',use:{...devices['Desktop Chrome']}},{name:'mobile',use:{...devices['iPhone 13'],defaultBrowserType:'chromium'}}],
  webServer:{command:'node tests/browser-server.mjs',url:'http://127.0.0.1:4173',reuseExistingServer:false,timeout:30000}
});
