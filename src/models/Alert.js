const mongoose = require('mongoose');

const alertSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'User ID is required']
  },
  bikeId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Bike',
    required: [true, 'Bike ID is required']
  },
  type: {
    type: String,
    required: [true, 'Alert type is required'],
    enum: [
      'low_fuel',
      'low_battery',
      'harsh_braking',
      'harsh_acceleration',
      'over_speed',
      'geofence_violation',
      'unauthorized_access',
      'maintenance_due',
      'ota_update_available',
      'connection_lost',
      'engine_malfunction',
      'theft_attempt',
      'accident_detected',
      'tire_pressure_low',
      'engine_overheat',
      'immobilizer_triggered'
    ]
  },
  severity: {
    type: String,
    enum: ['low', 'medium', 'high', 'critical'],
    default: 'medium'
  },
  title: {
    type: String,
    required: [true, 'Alert title is required']
  },
  message: {
    type: String,
    required: [true, 'Alert message is required']
  },
  data: {
    // Flexible field for alert-specific data
    location: {
      type: [Number], // [longitude, latitude]
      index: '2dsphere'
    },
    speed: Number,
    fuelLevel: Number,
    batteryLevel: Number,
    temperature: Number,
    pressure: Number,
    dtcCode: String,
    value: mongoose.Schema.Types.Mixed
  },
  status: {
    type: String,
    enum: ['active', 'acknowledged', 'resolved', 'dismissed'],
    default: 'active'
  },
  priority: {
    type: Number,
    min: 1,
    max: 10,
    default: 5
  },
  resolved: {
    type: Boolean,
    default: false
  },
  resolvedAt: Date,
  resolvedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  acknowledgedAt: Date,
  acknowledgedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  notifications: {
    push: {
      sent: { type: Boolean, default: false },
      sentAt: Date
    },
    sms: {
      sent: { type: Boolean, default: false },
      sentAt: Date
    },
    email: {
      sent: { type: Boolean, default: false },
      sentAt: Date
    }
  },
  actions: [{
    type: String,
    label: String,
    endpoint: String,
    method: String,
    params: mongoose.Schema.Types.Mixed
  }],
  relatedTrip: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Trip'
  },
  expiresAt: Date,
  metadata: {
    source: {
      type: String,
      enum: ['vehicle', 'system', 'user', 'service'],
      default: 'vehicle'
    },
    category: {
      type: String,
      enum: ['safety', 'security', 'maintenance', 'performance', 'connectivity'],
      default: 'safety'
    },
    autoResolve: {
      type: Boolean,
      default: false
    },
    requiresAction: {
      type: Boolean,
      default: false
    }
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Indexes for efficient queries
alertSchema.index({ userId: 1, createdAt: -1 });
alertSchema.index({ bikeId: 1, createdAt: -1 });
alertSchema.index({ type: 1, status: 1 });
alertSchema.index({ severity: 1, resolved: 1 });
alertSchema.index({ 'data.location': '2dsphere' });
alertSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// Virtual for alert age
alertSchema.virtual('age').get(function() {
  return Date.now() - this.createdAt;
});

// Virtual for formatted creation time
alertSchema.virtual('timeAgo').get(function() {
  const now = new Date();
  const diffMs = now - this.createdAt;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);
  
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins} minute${diffMins !== 1 ? 's' : ''} ago`;
  if (diffHours < 24) return `${diffHours} hour${diffHours !== 1 ? 's' : ''} ago`;
  return `${diffDays} day${diffDays !== 1 ? 's' : ''} ago`;
});

// Instance method to acknowledge alert
alertSchema.methods.acknowledge = function(userId) {
  this.status = 'acknowledged';
  this.acknowledgedAt = new Date();
  this.acknowledgedBy = userId;
  return this.save();
};

// Instance method to resolve alert
alertSchema.methods.resolve = function(userId) {
  this.status = 'resolved';
  this.resolved = true;
  this.resolvedAt = new Date();
  this.resolvedBy = userId;
  return this.save();
};

// Instance method to dismiss alert
alertSchema.methods.dismiss = function() {
  this.status = 'dismissed';
  return this.save();
};

// Instance method to mark notification as sent
alertSchema.methods.markNotificationSent = function(type) {
  if (this.notifications[type]) {
    this.notifications[type].sent = true;
    this.notifications[type].sentAt = new Date();
  }
  return this.save();
};

// Static method to create fuel alert
alertSchema.statics.createFuelAlert = function(userId, bikeId, fuelLevel, location) {
  return this.create({
    userId,
    bikeId,
    type: 'low_fuel',
    severity: fuelLevel < 10 ? 'high' : 'medium',
    title: 'Low Fuel Alert',
    message: `Your bike's fuel level is at ${fuelLevel}%. Consider refueling soon.`,
    data: {
      fuelLevel,
      location
    },
    metadata: {
      category: 'maintenance',
      requiresAction: true
    }
  });
};

// Static method to create geofence alert
alertSchema.statics.createGeofenceAlert = function(userId, bikeId, location, distance) {
  return this.create({
    userId,
    bikeId,
    type: 'geofence_violation',
    severity: 'high',
    title: 'Geofence Violation',
    message: `Your bike has moved outside the defined geofence area by ${distance}m.`,
    data: {
      location,
      value: distance
    },
    metadata: {
      category: 'security',
      requiresAction: true
    }
  });
};

// Static method to create harsh event alert
alertSchema.statics.createHarshEventAlert = function(userId, bikeId, eventType, location, severity, value) {
  const titles = {
    harsh_braking: 'Harsh Braking Detected',
    harsh_acceleration: 'Harsh Acceleration Detected',
    over_speed: 'Over-speeding Detected'
  };
  
  const messages = {
    harsh_braking: `Harsh braking event detected. Drive safely!`,
    harsh_acceleration: `Harsh acceleration event detected. Drive smoothly!`,
    over_speed: `Over-speeding detected at ${value} km/h. Please maintain safe speeds.`
  };
  
  return this.create({
    userId,
    bikeId,
    type: eventType,
    severity,
    title: titles[eventType] || 'Driving Event Detected',
    message: messages[eventType] || 'A driving event was detected.',
    data: {
      location,
      speed: eventType === 'over_speed' ? value : undefined,
      value
    },
    metadata: {
      category: 'safety',
      autoResolve: true
    }
  });
};

// Static method to create maintenance alert
alertSchema.statics.createMaintenanceAlert = function(userId, bikeId, type, dueDate, odometer) {
  return this.create({
    userId,
    bikeId,
    type: 'maintenance_due',
    severity: 'medium',
    title: 'Service Reminder',
    message: `Your bike is due for ${type} service. Current odometer: ${odometer} km.`,
    data: {
      value: {
        serviceType: type,
        dueDate,
        odometer
      }
    },
    metadata: {
      category: 'maintenance',
      requiresAction: true
    }
  });
};

// Static method to find active alerts for user
alertSchema.statics.findActiveByUser = function(userId) {
  return this.find({
    userId,
    status: { $in: ['active', 'acknowledged'] },
    resolved: false
  }).sort({ createdAt: -1 }).populate('bikeId', 'model vin');
};

// Static method to find critical alerts
alertSchema.statics.findCritical = function() {
  return this.find({
    severity: 'critical',
    resolved: false,
    status: { $ne: 'dismissed' }
  }).populate('userId', 'name phone').populate('bikeId', 'model vin');
};

// Static method to find alerts requiring action
alertSchema.statics.findRequiringAction = function(userId) {
  return this.find({
    userId,
    'metadata.requiresAction': true,
    resolved: false,
    status: { $ne: 'dismissed' }
  }).sort({ priority: -1, createdAt: -1 });
};

// Pre-save middleware to set expiration for auto-resolving alerts
alertSchema.pre('save', function(next) {
  if (this.isNew && this.metadata.autoResolve) {
    // Auto-resolve after 24 hours for certain alert types
    const autoResolveTypes = ['harsh_braking', 'harsh_acceleration', 'over_speed'];
    if (autoResolveTypes.includes(this.type)) {
      this.expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    }
  }
  next();
});

module.exports = mongoose.model('Alert', alertSchema);