module.exports = {
  apps: [
    {
      name: 'waudience-server',
      script: 'src/index.js',
      instances: 1, // Single instance required for Baileys WebSocket multi-device sessions
      autorestart: true,
      watch: false,
      max_memory_restart: '1G',
      env: {
        NODE_ENV: 'production',
        PORT: 4000
      }
    }
  ]
};
