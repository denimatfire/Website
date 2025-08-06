const mongoose = require('mongoose');

const alertSchema = new mongoose.Schema({
  type: {
    type: String,
    enum: ['low_fuel', 'harsh_braking', 'harsh_acceleration', 'overspeed', 'geofence_breach', 'maintenance_due', 'battery_low', 'tire_pressure', 'engine_warning'],
    required: true
  },
  message: {
    type: String,
    required: true
  },
  severity: {
    type: String,
    enum: ['low', 'medium', 'high', 'critical'],
    default: 'medium'
  },
  isRead: {
    type: Boolean,
    default: false
  },
  location: {
    latitude: Number,
    longitude: Number,
    address: String
  }
}, {
  timestamps: true
});

const bikeSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  vin: {
    type: String,
    required: true,
    unique: true,
    uppercase: true,
    match: /^[A-HJ-NPR-Z0-9]{17}$/
  },
  model: {
    name: { type: String, required: true },
    year: { type: Number, required: true },
    engineCapacity: { type: Number },
    color: { type: String },
    variant: { type: String }
  },
  currentStatus: {
    ignition: {
      type: String,
      enum: ['on', 'off', 'accessory'],
      default: 'off'
    },
    fuelLevel: {
      type: Number,
      min: 0,
      max: 100,
      default: 0
    },
    batteryLevel: {
      type: Number,
      min: 0,
      max: 100,
      default: 100
    },
    location: {
      latitude: { type: Number, required: true },
      longitude: { type: Number, required: true },
      address: String,
      lastUpdated: { type: Date, default: Date.now }
    },
    connectionStatus: {
      type: String,
      enum: ['connected', 'disconnected', 'weak'],
      default: 'disconnected'
    },
    speed: {
      type: Number,
      default: 0,
      min: 0
    },
    odometer: {
      type: Number,
      default: 0,
      min: 0
    },
    engineTemp: {
      type: Number,
      default: 0
    },
    alerts: [alertSchema],
    security: {
      isLocked: { type: Boolean, default: false },
      vacationMode: { type: Boolean, default: false },
      extendedMode: { type: Boolean, default: false },
      immobilizer: { type: Boolean, default: false }
    },
    diagnostics: {
      dtcCodes: [String],
      engineHours: { type: Number, default: 0 },
      lastDiagnosticRun: Date
    },
    tpms: {
      frontPressure: { type: Number, default: 0 },
      rearPressure: { type: Number, default: 0 },
      frontTemp: { type: Number, default: 0 },
      rearTemp: { type: Number, default: 0 }
    }
  },
  lastServiceDate: Date,
  nextServiceDue: {
    date: Date,
    odometer: Number,
    type: String
  },
  otaStatus: {
    currentVersion: { type: String, default: '1.0.0' },
    latestVersion: String,
    updateAvailable: { type: Boolean, default: false },
    updateInProgress: { type: Boolean, default: false },
    lastUpdateDate: Date,
    updateHistory: [{
      version: String,
      date: Date,
      description: String
    }]
  },
  tripIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Trip'
  }],
  geofence: {
    enabled: { type: Boolean, default: false },
    radius: { type: Number, default: 500 }, // meters
    centerLat: Number,
    centerLng: Number,
    sensitivity: {
      type: String,
      enum: ['low', 'medium', 'high'],
      default: 'medium'
    }
  },
  isActive: {
    type: Boolean,
    default: true
  },
  telematicsUnit: {
    imei: String,
    simNumber: String,
    firmwareVersion: String,
    lastPing: Date
  }
}, {
  timestamps: true
});

// Indexes for performance
bikeSchema.index({ userId: 1 });
bikeSchema.index({ vin: 1 });
bikeSchema.index({ 'currentStatus.location': '2dsphere' });
bikeSchema.index({ 'currentStatus.connectionStatus': 1 });

// Virtual for unread alerts count
bikeSchema.virtual('unreadAlertsCount').get(function() {
  return this.currentStatus.alerts.filter(alert => !alert.isRead).length;
});

// Method to add alert
bikeSchema.methods.addAlert = function(alertData) {
  this.currentStatus.alerts.push({
    ...alertData,
    createdAt: new Date()
  });
  
  // Keep only last 50 alerts
  if (this.currentStatus.alerts.length > 50) {
    this.currentStatus.alerts = this.currentStatus.alerts.slice(-50);
  }
  
  return this.save();
};

// Method to mark alert as read
bikeSchema.methods.markAlertAsRead = function(alertId) {
  const alert = this.currentStatus.alerts.id(alertId);
  if (alert) {
    alert.isRead = true;
    return this.save();
  }
  return Promise.resolve(this);
};

// Method to update location
bikeSchema.methods.updateLocation = function(latitude, longitude, address = null) {
  this.currentStatus.location = {
    latitude,
    longitude,
    address,
    lastUpdated: new Date()
  };
  return this.save();
};

// Method to check if bike is within geofence
bikeSchema.methods.isWithinGeofence = function() {
  if (!this.geofence.enabled) return true;
  
  const { latitude, longitude } = this.currentStatus.location;
  const { centerLat, centerLng, radius } = this.geofence;
  
  // Haversine formula for distance calculation
  const R = 6371000; // Earth's radius in meters
  const dLat = (centerLat - latitude) * Math.PI / 180;
  const dLon = (centerLng - longitude) * Math.PI / 180;
  const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
    Math.cos(latitude * Math.PI / 180) * Math.cos(centerLat * Math.PI / 180) *
    Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  const distance = R * c;
  
  return distance <= radius;
};

module.exports = mongoose.model('Bike', bikeSchema);