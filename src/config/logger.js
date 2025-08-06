const winston = require('winston');
const path = require('path');

// Create logs directory if it doesn't exist
const fs = require('fs');
const logDir = 'logs';
if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir);
}

// Define log format
const logFormat = winston.format.combine(
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  winston.format.errors({ stack: true }),
  winston.format.json(),
  winston.format.prettyPrint()
);

// Console format for development
const consoleFormat = winston.format.combine(
  winston.format.colorize(),
  winston.format.timestamp({ format: 'HH:mm:ss' }),
  winston.format.printf(({ timestamp, level, message, stack }) => {
    return `${timestamp} [${level}]: ${stack || message}`;
  })
);

// Create logger instance
const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: logFormat,
  defaultMeta: { service: 're-companion-backend' },
  transports: [
    // Write all logs with level 'error' and below to 'error.log'
    new winston.transports.File({
      filename: path.join(logDir, 'error.log'),
      level: 'error',
      maxsize: 5242880, // 5MB
      maxFiles: 5,
    }),
    
    // Write all logs with level 'info' and below to 'combined.log'
    new winston.transports.File({
      filename: path.join(logDir, 'combined.log'),
      maxsize: 5242880, // 5MB
      maxFiles: 5,
    }),
    
    // Separate log for audit events (security, vehicle actions)
    new winston.transports.File({
      filename: path.join(logDir, 'audit.log'),
      level: 'warn',
      maxsize: 5242880, // 5MB
      maxFiles: 10,
    })
  ],
});

// If we're not in production, log to console as well
if (process.env.NODE_ENV !== 'production') {
  logger.add(new winston.transports.Console({
    format: consoleFormat
  }));
}

// Create audit logger for security events
const auditLogger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  defaultMeta: { type: 'audit' },
  transports: [
    new winston.transports.File({
      filename: path.join(logDir, 'audit.log'),
      maxsize: 5242880,
      maxFiles: 10,
    })
  ]
});

// Helper methods for structured logging
const logHelpers = {
  // Log authentication events
  authEvent: (event, userId, details = {}) => {
    auditLogger.info({
      event: 'auth',
      action: event,
      userId,
      ...details,
      timestamp: new Date().toISOString()
    });
  },

  // Log vehicle actions
  vehicleAction: (action, userId, bikeId, details = {}) => {
    auditLogger.info({
      event: 'vehicle_action',
      action,
      userId,
      bikeId,
      ...details,
      timestamp: new Date().toISOString()
    });
  },

  // Log security events
  securityEvent: (event, userId, details = {}) => {
    auditLogger.warn({
      event: 'security',
      action: event,
      userId,
      ...details,
      timestamp: new Date().toISOString()
    });
  },

  // Log API access
  apiAccess: (method, endpoint, userId, statusCode, responseTime) => {
    logger.info({
      event: 'api_access',
      method,
      endpoint,
      userId,
      statusCode,
      responseTime,
      timestamp: new Date().toISOString()
    });
  }
};

// Add helper methods to main logger
logger.audit = logHelpers;

module.exports = logger;