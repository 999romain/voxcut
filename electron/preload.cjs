const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("voxcutDesktop", {
  isDesktop: true,
  platform: process.platform,
});
