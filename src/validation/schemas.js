const Joi = require('joi');

// Common validation patterns
const objectId = Joi.string().regex(/^[0-9a-fA-F]{24}$/).message('Invalid ObjectId format');
const phone = Joi.string().regex(/^[+]?[1-9][\d]{10,14}$/).message('Invalid phone number format');
const email = Joi.string().email().message('Invalid email format');
const vin = Joi.string().regex(/^[A-HJ-NPR-Z0-9]{17}$/).message('Invalid VIN format');

// Home module validation schemas
const homeValidation = {
  quickAction: Joi.object({
    bikeId: objectId.required(),
    action: Joi.string().valid(
      'toggle_vacation_mode',
      'toggle_extended_mode',
      'lock_bike',
      'unlock_bike',
      'share_live_location',
      'trigger_horn',
      'trigger_lights'
    ).required(),
    data: Joi.object().optional()
  })
};

// Navigation module validation schemas
const navigationValidation = {
  startTrip: Joi.object({
    bikeId: objectId.required(),
    startLocation: Joi.object({
      latitude: Joi.number().min(-90).max(90).required(),
      longitude: Joi.number().min(-180).max(180).required(),
      address: Joi.string().optional()
    }).required(),
    geoFence: Joi.object({
      enabled: Joi.boolean().default(false),
      radius: Joi.number().min(50).max(5000).default(500),
      centerLat: Joi.number().min(-90).max(90),
      centerLng: Joi.number().min(-180).max(180),
      sensitivity: Joi.string().valid('low', 'medium', 'high').default('medium')
    }).optional()
  }),

  endTrip: Joi.object({
    endLocation: Joi.object({
      latitude: Joi.number().min(-90).max(90).required(),
      longitude: Joi.number().min(-180).max(180).required(),
      address: Joi.string().optional()
    }).required(),
    notes: Joi.string().max(500).optional(),
    tags: Joi.array().items(Joi.string()).max(10).optional()
  }),

  addTripPoint: Joi.object({
    latitude: Joi.number().min(-90).max(90).required(),
    longitude: Joi.number().min(-180).max(180).required(),
    speed: Joi.number().min(0).optional(),
    altitude: Joi.number().optional(),
    heading: Joi.number().min(0).max(360).optional(),
    timestamp: Joi.date().optional()
  }),

  shareTrip: Joi.object({
    duration: Joi.number().min(1).max(24).default(1), // hours
    contacts: Joi.array().items(
      Joi.object({
        name: Joi.string().required(),
        phone: phone.required()
      })
    ).max(5).optional()
  }),

  setGeofence: Joi.object({
    bikeId: objectId.required(),
    enabled: Joi.boolean().required(),
    radius: Joi.number().min(50).max(5000).default(500),
    centerLat: Joi.number().min(-90).max(90).required(),
    centerLng: Joi.number().min(-180).max(180).required(),
    sensitivity: Joi.string().valid('low', 'medium', 'high').default('medium')
  })
};

// MyRE module validation schemas
const myreValidation = {
  updateProfile: Joi.object({
    name: Joi.string().min(2).max(100).optional(),
    email: email.optional(),
    phone: phone.optional(),
    preferences: Joi.object({
      notifications: Joi.object({
        push: Joi.boolean().optional(),
        sms: Joi.boolean().optional(),
        email: Joi.boolean().optional()
      }).optional(),
      privacy: Joi.object({
        shareLocation: Joi.boolean().optional(),
        shareTrips: Joi.boolean().optional(),
        analytics: Joi.boolean().optional()
      }).optional(),
      units: Joi.object({
        distance: Joi.string().valid('km', 'miles').optional(),
        fuel: Joi.string().valid('liters', 'gallons').optional(),
        temperature: Joi.string().valid('celsius', 'fahrenheit').optional()
      }).optional()
    }).optional(),
    emergencyContacts: Joi.array().items(
      Joi.object({
        name: Joi.string().required(),
        phone: phone.required(),
        relationship: Joi.string().optional()
      })
    ).max(3).optional()
  }),

  updatePin: Joi.object({
    currentPin: Joi.string().regex(/^\d{4,6}$/).required(),
    newPin: Joi.string().regex(/^\d{4,6}$/).required(),
    confirmPin: Joi.string().regex(/^\d{4,6}$/).required()
  }).custom((value, helpers) => {
    if (value.newPin !== value.confirmPin) {
      return helpers.error('any.custom', { message: 'PIN confirmation does not match' });
    }
    if (value.currentPin === value.newPin) {
      return helpers.error('any.custom', { message: 'New PIN must be different from current PIN' });
    }
    return value;
  }),

  bookService: Joi.object({
    bikeId: objectId.required(),
    serviceCenterId: Joi.string().required(),
    serviceType: Joi.string().valid(
      'routine_maintenance',
      'oil_change',
      'brake_service',
      'tire_replacement',
      'battery_service',
      'chain_maintenance',
      'engine_service',
      'electrical_repair',
      'body_repair',
      'warranty_service',
      'recall_service',
      'custom_service'
    ).required(),
    scheduledDate: Joi.date().min('now').required(),
    scheduledTime: Joi.string().regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/).required(),
    customerNotes: Joi.string().max(500).optional(),
    priority: Joi.string().valid('low', 'normal', 'high', 'urgent').default('normal')
  }),

  submitFeedback: Joi.object({
    serviceId: objectId.required(),
    rating: Joi.object({
      overall: Joi.number().min(1).max(5).required(),
      service: Joi.number().min(1).max(5).optional(),
      timeliness: Joi.number().min(1).max(5).optional(),
      staff: Joi.number().min(1).max(5).optional(),
      facility: Joi.number().min(1).max(5).optional()
    }).required(),
    comments: Joi.string().max(1000).optional(),
    wouldRecommend: Joi.boolean().optional()
  }),

  updateSecurityMode: Joi.object({
    bikeId: objectId.required(),
    mode: Joi.string().valid('vacation', 'extended', 'normal').required(),
    enabled: Joi.boolean().required()
  }),

  updatePrivacySettings: Joi.object({
    shareLocation: Joi.boolean().optional(),
    shareTrips: Joi.boolean().optional(),
    analytics: Joi.boolean().optional(),
    notifications: Joi.object({
      push: Joi.boolean().optional(),
      sms: Joi.boolean().optional(),
      email: Joi.boolean().optional()
    }).optional()
  })
};

// Auth validation schemas
const authValidation = {
  register: Joi.object({
    name: Joi.string().min(2).max(100).required(),
    phone: phone.required(),
    email: email.required(),
    pin: Joi.string().regex(/^\d{4,6}$/).required(),
    confirmPin: Joi.string().regex(/^\d{4,6}$/).required(),
    deviceId: Joi.string().optional()
  }).custom((value, helpers) => {
    if (value.pin !== value.confirmPin) {
      return helpers.error('any.custom', { message: 'PIN confirmation does not match' });
    }
    return value;
  }),

  login: Joi.object({
    identifier: Joi.alternatives().try(phone, email).required(),
    pin: Joi.string().regex(/^\d{4,6}$/).required(),
    deviceId: Joi.string().optional()
  }),

  refreshToken: Joi.object({
    refreshToken: Joi.string().required()
  }),

  forgotPin: Joi.object({
    identifier: Joi.alternatives().try(phone, email).required()
  }),

  resetPin: Joi.object({
    token: Joi.string().required(),
    newPin: Joi.string().regex(/^\d{4,6}$/).required(),
    confirmPin: Joi.string().regex(/^\d{4,6}$/).required()
  }).custom((value, helpers) => {
    if (value.newPin !== value.confirmPin) {
      return helpers.error('any.custom', { message: 'PIN confirmation does not match' });
    }
    return value;
  }),

  verifyOtp: Joi.object({
    phone: phone.required(),
    otp: Joi.string().regex(/^\d{6}$/).required()
  })
};

// Bike management validation schemas
const bikeValidation = {
  addBike: Joi.object({
    vin: vin.required(),
    model: Joi.object({
      name: Joi.string().required(),
      year: Joi.number().min(2000).max(new Date().getFullYear() + 1).required(),
      engineCapacity: Joi.number().min(100).max(2000).optional(),
      color: Joi.string().optional(),
      variant: Joi.string().optional()
    }).required(),
    initialLocation: Joi.object({
      latitude: Joi.number().min(-90).max(90).required(),
      longitude: Joi.number().min(-180).max(180).required(),
      address: Joi.string().optional()
    }).required(),
    telematicsUnit: Joi.object({
      imei: Joi.string().regex(/^\d{15}$/).required(),
      simNumber: Joi.string().optional(),
      firmwareVersion: Joi.string().optional()
    }).optional()
  }),

  updateBike: Joi.object({
    model: Joi.object({
      name: Joi.string().optional(),
      year: Joi.number().min(2000).max(new Date().getFullYear() + 1).optional(),
      engineCapacity: Joi.number().min(100).max(2000).optional(),
      color: Joi.string().optional(),
      variant: Joi.string().optional()
    }).optional(),
    geofence: Joi.object({
      enabled: Joi.boolean().optional(),
      radius: Joi.number().min(50).max(5000).optional(),
      centerLat: Joi.number().min(-90).max(90).optional(),
      centerLng: Joi.number().min(-180).max(180).optional(),
      sensitivity: Joi.string().valid('low', 'medium', 'high').optional()
    }).optional()
  }),

  updateStatus: Joi.object({
    ignition: Joi.string().valid('on', 'off', 'accessory').optional(),
    fuelLevel: Joi.number().min(0).max(100).optional(),
    batteryLevel: Joi.number().min(0).max(100).optional(),
    location: Joi.object({
      latitude: Joi.number().min(-90).max(90).required(),
      longitude: Joi.number().min(-180).max(180).required(),
      address: Joi.string().optional()
    }).optional(),
    speed: Joi.number().min(0).optional(),
    odometer: Joi.number().min(0).optional(),
    engineTemp: Joi.number().optional(),
    tpms: Joi.object({
      frontPressure: Joi.number().min(0).optional(),
      rearPressure: Joi.number().min(0).optional(),
      frontTemp: Joi.number().optional(),
      rearTemp: Joi.number().optional()
    }).optional()
  }),

  addAlert: Joi.object({
    type: Joi.string().valid(
      'low_fuel',
      'harsh_braking',
      'harsh_acceleration',
      'overspeed',
      'geofence_breach',
      'maintenance_due',
      'battery_low',
      'tire_pressure',
      'engine_warning'
    ).required(),
    message: Joi.string().required(),
    severity: Joi.string().valid('low', 'medium', 'high', 'critical').default('medium'),
    location: Joi.object({
      latitude: Joi.number().min(-90).max(90).optional(),
      longitude: Joi.number().min(-180).max(180).optional(),
      address: Joi.string().optional()
    }).optional()
  })
};

// Query parameter validation schemas
const queryValidation = {
  pagination: Joi.object({
    page: Joi.number().min(1).default(1),
    limit: Joi.number().min(1).max(100).default(20),
    sort: Joi.string().optional(),
    order: Joi.string().valid('asc', 'desc').default('desc')
  }),

  dateRange: Joi.object({
    startDate: Joi.date().optional(),
    endDate: Joi.date().min(Joi.ref('startDate')).optional(),
    timezone: Joi.string().optional()
  }),

  tripFilters: Joi.object({
    status: Joi.string().valid('ongoing', 'completed', 'paused', 'cancelled').optional(),
    minDistance: Joi.number().min(0).optional(),
    maxDistance: Joi.number().min(Joi.ref('minDistance')).optional(),
    tags: Joi.array().items(Joi.string()).optional()
  })
};

module.exports = {
  homeValidation,
  navigationValidation,
  myreValidation,
  authValidation,
  bikeValidation,
  queryValidation
};