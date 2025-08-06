const logger = require('../utils/logger');

/**
 * Validation middleware factory
 * @param {Object} schema - Joi validation schema
 * @param {string} source - Source of data to validate ('body', 'query', 'params')
 * @returns {Function} Express middleware function
 */
const validateRequest = (schema, source = 'body') => {
  return (req, res, next) => {
    try {
      const dataToValidate = req[source];
      
      if (!dataToValidate) {
        return res.status(400).json({
          success: false,
          message: `No ${source} data provided`,
          code: 'VALIDATION_ERROR'
        });
      }

      const { error, value } = schema.validate(dataToValidate, {
        abortEarly: false, // Return all validation errors
        stripUnknown: true, // Remove unknown properties
        convert: true // Convert types (e.g., string to number)
      });

      if (error) {
        const validationErrors = error.details.map(detail => ({
          field: detail.path.join('.'),
          message: detail.message,
          value: detail.context?.value
        }));

        logger.warn('Validation failed', {
          source,
          errors: validationErrors,
          userId: req.user?._id,
          path: req.path
        });

        return res.status(400).json({
          success: false,
          message: 'Validation failed',
          code: 'VALIDATION_ERROR',
          errors: validationErrors
        });
      }

      // Replace original data with validated and sanitized data
      req[source] = value;
      next();

    } catch (err) {
      logger.error('Validation middleware error', err);
      return res.status(500).json({
        success: false,
        message: 'Internal validation error',
        code: 'VALIDATION_INTERNAL_ERROR'
      });
    }
  };
};

/**
 * Validate multiple sources (body, query, params)
 * @param {Object} schemas - Object with schemas for different sources
 * @returns {Function} Express middleware function
 */
const validateMultiple = (schemas) => {
  return (req, res, next) => {
    try {
      const errors = [];
      const validatedData = {};

      for (const [source, schema] of Object.entries(schemas)) {
        if (!req[source]) continue;

        const { error, value } = schema.validate(req[source], {
          abortEarly: false,
          stripUnknown: true,
          convert: true
        });

        if (error) {
          const sourceErrors = error.details.map(detail => ({
            source,
            field: detail.path.join('.'),
            message: detail.message,
            value: detail.context?.value
          }));
          errors.push(...sourceErrors);
        } else {
          validatedData[source] = value;
        }
      }

      if (errors.length > 0) {
        logger.warn('Multi-source validation failed', {
          errors,
          userId: req.user?._id,
          path: req.path
        });

        return res.status(400).json({
          success: false,
          message: 'Validation failed',
          code: 'VALIDATION_ERROR',
          errors
        });
      }

      // Replace original data with validated data
      for (const [source, value] of Object.entries(validatedData)) {
        req[source] = value;
      }

      next();

    } catch (err) {
      logger.error('Multi-validation middleware error', err);
      return res.status(500).json({
        success: false,
        message: 'Internal validation error',
        code: 'VALIDATION_INTERNAL_ERROR'
      });
    }
  };
};

/**
 * Validate query parameters with pagination
 * @param {Object} additionalSchema - Additional query validation schema
 * @returns {Function} Express middleware function
 */
const validateQuery = (additionalSchema = null) => {
  const Joi = require('joi');
  
  let baseSchema = Joi.object({
    page: Joi.number().min(1).default(1),
    limit: Joi.number().min(1).max(100).default(20),
    sort: Joi.string().optional(),
    order: Joi.string().valid('asc', 'desc').default('desc')
  });

  if (additionalSchema) {
    baseSchema = baseSchema.concat(additionalSchema);
  }

  return validateRequest(baseSchema, 'query');
};

/**
 * Validate ObjectId parameters
 * @param {string[]} paramNames - Array of parameter names to validate as ObjectIds
 * @returns {Function} Express middleware function
 */
const validateObjectIds = (paramNames) => {
  const Joi = require('joi');
  
  const schemaObject = {};
  paramNames.forEach(paramName => {
    schemaObject[paramName] = Joi.string()
      .regex(/^[0-9a-fA-F]{24}$/)
      .message(`Invalid ${paramName} format`);
  });

  const schema = Joi.object(schemaObject);
  return validateRequest(schema, 'params');
};

/**
 * Validate date range in query parameters
 * @returns {Function} Express middleware function
 */
const validateDateRange = () => {
  const Joi = require('joi');
  
  const schema = Joi.object({
    startDate: Joi.date().optional(),
    endDate: Joi.date().min(Joi.ref('startDate')).optional(),
    timezone: Joi.string().optional()
  }).unknown(true); // Allow other query parameters

  return validateRequest(schema, 'query');
};

/**
 * Sanitize and validate file upload
 * @param {Object} options - Upload options
 * @returns {Function} Express middleware function
 */
const validateFileUpload = (options = {}) => {
  const {
    allowedTypes = ['image/jpeg', 'image/png', 'image/gif'],
    maxSize = 5 * 1024 * 1024, // 5MB
    required = false
  } = options;

  return (req, res, next) => {
    try {
      if (!req.file && required) {
        return res.status(400).json({
          success: false,
          message: 'File upload is required',
          code: 'FILE_REQUIRED'
        });
      }

      if (!req.file) {
        return next();
      }

      // Validate file type
      if (!allowedTypes.includes(req.file.mimetype)) {
        return res.status(400).json({
          success: false,
          message: `File type not allowed. Allowed types: ${allowedTypes.join(', ')}`,
          code: 'INVALID_FILE_TYPE'
        });
      }

      // Validate file size
      if (req.file.size > maxSize) {
        return res.status(400).json({
          success: false,
          message: `File size too large. Maximum size: ${maxSize / (1024 * 1024)}MB`,
          code: 'FILE_TOO_LARGE'
        });
      }

      // Sanitize filename
      req.file.originalname = req.file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_');

      next();

    } catch (err) {
      logger.error('File validation error', err);
      return res.status(500).json({
        success: false,
        message: 'File validation error',
        code: 'FILE_VALIDATION_ERROR'
      });
    }
  };
};

/**
 * Custom validation middleware for complex business rules
 * @param {Function} validatorFunction - Custom validation function
 * @returns {Function} Express middleware function
 */
const customValidation = (validatorFunction) => {
  return async (req, res, next) => {
    try {
      const result = await validatorFunction(req);
      
      if (result.valid) {
        next();
      } else {
        return res.status(400).json({
          success: false,
          message: result.message || 'Validation failed',
          code: result.code || 'CUSTOM_VALIDATION_ERROR',
          errors: result.errors
        });
      }

    } catch (err) {
      logger.error('Custom validation error', err);
      return res.status(500).json({
        success: false,
        message: 'Custom validation error',
        code: 'CUSTOM_VALIDATION_INTERNAL_ERROR'
      });
    }
  };
};

/**
 * Validate IP address format
 * @returns {Function} Express middleware function
 */
const validateIP = () => {
  const Joi = require('joi');
  
  return (req, res, next) => {
    const ip = req.ip || req.connection.remoteAddress;
    
    const schema = Joi.string().ip({
      version: ['ipv4', 'ipv6'],
      cidr: 'forbidden'
    });

    const { error } = schema.validate(ip);
    
    if (error) {
      logger.warn('Invalid IP address', { ip, path: req.path });
      return res.status(400).json({
        success: false,
        message: 'Invalid IP address',
        code: 'INVALID_IP'
      });
    }

    next();
  };
};

/**
 * Validate request headers
 * @param {Object} requiredHeaders - Object with required headers and their validation schemas
 * @returns {Function} Express middleware function
 */
const validateHeaders = (requiredHeaders) => {
  const Joi = require('joi');
  
  return (req, res, next) => {
    try {
      const errors = [];

      for (const [headerName, schema] of Object.entries(requiredHeaders)) {
        const headerValue = req.headers[headerName.toLowerCase()];
        
        const { error } = schema.validate(headerValue);
        
        if (error) {
          errors.push({
            header: headerName,
            message: error.message,
            value: headerValue
          });
        }
      }

      if (errors.length > 0) {
        return res.status(400).json({
          success: false,
          message: 'Invalid headers',
          code: 'INVALID_HEADERS',
          errors
        });
      }

      next();

    } catch (err) {
      logger.error('Header validation error', err);
      return res.status(500).json({
        success: false,
        message: 'Header validation error',
        code: 'HEADER_VALIDATION_ERROR'
      });
    }
  };
};

module.exports = {
  validateRequest,
  validateMultiple,
  validateQuery,
  validateObjectIds,
  validateDateRange,
  validateFileUpload,
  customValidation,
  validateIP,
  validateHeaders
};