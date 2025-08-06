const redis = require('redis');
const logger = require('./logger');

let redisClient;

const connectRedis = async () => {
  try {
    redisClient = redis.createClient({
      host: process.env.REDIS_HOST || 'localhost',
      port: process.env.REDIS_PORT || 6379,
      password: process.env.REDIS_PASSWORD || undefined,
      retry_strategy: (options) => {
        if (options.error && options.error.code === 'ECONNREFUSED') {
          logger.error('Redis connection refused');
          return new Error('Redis connection refused');
        }
        if (options.total_retry_time > 1000 * 60 * 60) {
          logger.error('Redis retry time exhausted');
          return new Error('Retry time exhausted');
        }
        if (options.attempt > 10) {
          logger.error('Redis connection attempts exhausted');
          return undefined;
        }
        // Reconnect after
        return Math.min(options.attempt * 100, 3000);
      }
    });

    redisClient.on('error', (err) => {
      logger.error('Redis Client Error:', err);
    });

    redisClient.on('connect', () => {
      logger.info('Redis Client Connected');
    });

    redisClient.on('ready', () => {
      logger.info('Redis Client Ready');
    });

    redisClient.on('end', () => {
      logger.info('Redis Client Disconnected');
    });

    await redisClient.connect();
    return redisClient;
  } catch (error) {
    logger.error('Redis connection failed:', error);
    // Don't exit process, allow app to run without Redis
    return null;
  }
};

// Cache helper functions
const cacheHelpers = {
  // Cache vehicle status
  async setVehicleStatus(bikeId, status, ttl = 300) {
    if (!redisClient) return false;
    try {
      await redisClient.setEx(`vehicle:status:${bikeId}`, ttl, JSON.stringify(status));
      return true;
    } catch (error) {
      logger.error('Redis set vehicle status error:', error);
      return false;
    }
  },

  async getVehicleStatus(bikeId) {
    if (!redisClient) return null;
    try {
      const status = await redisClient.get(`vehicle:status:${bikeId}`);
      return status ? JSON.parse(status) : null;
    } catch (error) {
      logger.error('Redis get vehicle status error:', error);
      return null;
    }
  },

  // Cache alerts
  async setUserAlerts(userId, alerts, ttl = 600) {
    if (!redisClient) return false;
    try {
      await redisClient.setEx(`user:alerts:${userId}`, ttl, JSON.stringify(alerts));
      return true;
    } catch (error) {
      logger.error('Redis set user alerts error:', error);
      return false;
    }
  },

  async getUserAlerts(userId) {
    if (!redisClient) return null;
    try {
      const alerts = await redisClient.get(`user:alerts:${userId}`);
      return alerts ? JSON.parse(alerts) : null;
    } catch (error) {
      logger.error('Redis get user alerts error:', error);
      return null;
    }
  },

  // Cache live location
  async setLiveLocation(bikeId, location, ttl = 60) {
    if (!redisClient) return false;
    try {
      await redisClient.setEx(`bike:location:${bikeId}`, ttl, JSON.stringify(location));
      return true;
    } catch (error) {
      logger.error('Redis set live location error:', error);
      return false;
    }
  },

  async getLiveLocation(bikeId) {
    if (!redisClient) return null;
    try {
      const location = await redisClient.get(`bike:location:${bikeId}`);
      return location ? JSON.parse(location) : null;
    } catch (error) {
      logger.error('Redis get live location error:', error);
      return null;
    }
  },

  // Generic cache methods
  async set(key, value, ttl = 300) {
    if (!redisClient) return false;
    try {
      await redisClient.setEx(key, ttl, JSON.stringify(value));
      return true;
    } catch (error) {
      logger.error('Redis set error:', error);
      return false;
    }
  },

  async get(key) {
    if (!redisClient) return null;
    try {
      const value = await redisClient.get(key);
      return value ? JSON.parse(value) : null;
    } catch (error) {
      logger.error('Redis get error:', error);
      return null;
    }
  },

  async del(key) {
    if (!redisClient) return false;
    try {
      await redisClient.del(key);
      return true;
    } catch (error) {
      logger.error('Redis delete error:', error);
      return false;
    }
  }
};

module.exports = {
  connectRedis,
  getRedisClient: () => redisClient,
  cache: cacheHelpers
};