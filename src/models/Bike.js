const mongoose = require('mongoose');

const bikeSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'User ID is required']
  },
  vin: {
    type: String,
    required: [true, 'VIN is required'],
    unique: true,
    uppercase: true,
    match: [/^[A-HJ-NPR-Z0-9]{17}$/, 'Please provide a valid VIN']
  },
  model: {
    name: {
      type: String,
      required: [true, 'Model name is required']
    },
    variant: String,
    year: {
      type: Number,
      required: [true, 'Manufacturing year is required'],
      min: 2000,
      max: new Date().getFullYear() + 1
    },
    engineCapacity: Number,
    fuelCapacity: Number,
    color: String
  },
  currentStatus: {
    ignition: {
      type: Boolean,
      default: false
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
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point'
      },
      coordinates: {
        type: [Number], // [longitude, latitude]
        default: [0, 0]
      },
      address: String,
      timestamp: {
        type: Date,
        default: Date.now
      }
    },
    connectionStatus: {
      type: String,
      enum: ['connected', 'disconnected', 'unknown'],
      default: 'unknown'
    },
    lastSeen: {
      type: Date,
      default: Date.now
    },
    odometer: {
      type: Number,
      default: 0,
      min: 0
    },
    speed: {
      type: Number,
      default: 0,
      min: 0
    },
    rpm: {
      type: Number,
      default: 0,
      min: 0
    },
    engineTemp: Number,
    tirePressure: {
      front: Number,
      rear: Number
    },
    alerts: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Alert'
    }]
  },
  securitySettings: {
    vacationMode: {
      enabled: { type: Boolean, default: false },
      activatedAt: Date,
      duration: Number // in days
    },
    extendedMode: {
      enabled: { type: Boolean, default: false },
      activatedAt: Date
    },
    geofence: {
      enabled: { type: Boolean, default: false },
      center: {
        type: [Number], // [longitude, latitude]
        default: [0, 0]
      },
      radius: { type: Number, default: 1000 }, // in meters
      sensitivity: {
        type: String,
        enum: ['low', 'medium', 'high'],
        default: 'medium'
      }
    },
    immobilizer: {
      type: Boolean,
      default: false
    }
  },
  otaStatus: {
    currentVersion: String,
    availableVersion: String,
    updateAvailable: {
      type: Boolean,
      default: false
    },
    lastUpdateCheck: {
      type: Date,
      default: Date.now
    },
    updateHistory: [{
      version: String,
      installedAt: Date,
      status: {
        type: String,
        enum: ['success', 'failed', 'in_progress']
      }
    }]
  },
  serviceInfo: {
    lastServiceDate: Date,
    nextServiceDue: Date,
    serviceInterval: {
      type: Number,
      default: 10000 // km
    },
    warrantyExpiry: Date
  },
  diagnostics: {
    dtcCodes: [{
      code: String,
      description: String,
      severity: {
        type: String,
        enum: ['low', 'medium', 'high', 'critical']
      },
      detectedAt: Date,
      resolved: {
        type: Boolean,
        default: false
      }
    }],
    lastDiagnosticRun: Date,
    healthScore: {
      type: Number,
      min: 0,
      max: 100,
      default: 100
    }
  },
  trips: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Trip'
  }],
  isActive: {
    type: Boolean,
    default: true
  },
  registrationNumber: String,
  purchaseDate: Date,
  insuranceExpiry: Date
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Geospatial index for location queries
bikeSchema.index({ 'currentStatus.location': '2dsphere' });
bikeSchema.index({ userId: 1 });
bikeSchema.index({ vin: 1 });
bikeSchema.index({ 'currentStatus.connectionStatus': 1 });

// Virtual for recent trips
bikeSchema.virtual('recentTrips', {
  ref: 'Trip',
  localField: '_id',
  foreignField: 'bikeId',
  options: { 
    sort: { startTime: -1 },
    limit: 10
  }
});

// Virtual for active alerts
bikeSchema.virtual('activeAlerts', {
  ref: 'Alert',
  localField: '_id',
  foreignField: 'bikeId',
  match: { resolved: false }
});

// Instance method to update location
bikeSchema.methods.updateLocation = function(longitude, latitude, address = null) {
  this.currentStatus.location = {
    type: 'Point',
    coordinates: [longitude, latitude],
    address,
    timestamp: new Date()
  };
  this.currentStatus.lastSeen = new Date();
  return this.save();
};

// Instance method to check if bike is in geofence
bikeSchema.methods.isInGeofence = function() {
  if (!this.securitySettings.geofence.enabled) return true;
  
  const [centerLng, centerLat] = this.securitySettings.geofence.center;
  const [bikeLng, bikeLat] = this.currentStatus.location.coordinates;
  
  // Calculate distance using Haversine formula (simplified)
  const R = 6371000; // Earth's radius in meters
  const dLat = (bikeLat - centerLat) * Math.PI / 180;
  const dLng = (bikeLng - centerLng) * Math.PI / 180;
  const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
            Math.cos(centerLat * Math.PI / 180) * Math.cos(bikeLat * Math.PI / 180) *
            Math.sin(dLng/2) * Math.sin(dLng/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  const distance = R * c;
  
  return distance <= this.securitySettings.geofence.radius;
};

// Instance method to activate vacation mode
bikeSchema.methods.activateVacationMode = function(duration = 30) {
  this.securitySettings.vacationMode = {
    enabled: true,
    activatedAt: new Date(),
    duration
  };
  return this.save();
};

// Instance method to check if service is due
bikeSchema.methods.isServiceDue = function() {
  if (!this.serviceInfo.nextServiceDue) return false;
  return new Date() >= this.serviceInfo.nextServiceDue;
};

// Static method to find bikes by user
bikeSchema.statics.findByUser = function(userId) {
  return this.find({ 
    userId, 
    isActive: true 
  }).populate('currentStatus.alerts');
};

// Static method to find connected bikes
bikeSchema.statics.findConnected = function() {
  return this.find({ 
    'currentStatus.connectionStatus': 'connected',
    isActive: true 
  });
};

module.exports = mongoose.model('Bike', bikeSchema);