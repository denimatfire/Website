const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Name is required'],
    trim: true,
    maxLength: [100, 'Name cannot exceed 100 characters']
  },
  phone: {
    type: String,
    required: [true, 'Phone number is required'],
    unique: true,
    match: [/^[+]?[\d\s-()]+$/, 'Please provide a valid phone number']
  },
  email: {
    type: String,
    required: [true, 'Email is required'],
    unique: true,
    lowercase: true,
    match: [/^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,3})+$/, 'Please provide a valid email']
  },
  pinHash: {
    type: String,
    required: [true, 'PIN is required'],
    minLength: 60 // bcrypt hash length
  },
  bikes: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Bike'
  }],
  preferences: {
    notifications: {
      lowFuel: { type: Boolean, default: true },
      harshBraking: { type: Boolean, default: true },
      geofenceAlert: { type: Boolean, default: true },
      serviceReminder: { type: Boolean, default: true },
      otaUpdate: { type: Boolean, default: true }
    },
    privacy: {
      shareLocation: { type: Boolean, default: false },
      shareTrips: { type: Boolean, default: false },
      allowTelemetry: { type: Boolean, default: true }
    },
    units: {
      distance: { type: String, enum: ['km', 'miles'], default: 'km' },
      fuel: { type: String, enum: ['liters', 'gallons'], default: 'liters' },
      temperature: { type: String, enum: ['celsius', 'fahrenheit'], default: 'celsius' }
    }
  },
  role: {
    type: String,
    enum: ['rider', 'service_center', 'admin'],
    default: 'rider'
  },
  authTokens: [{
    token: {
      type: String,
      required: true
    },
    deviceId: String,
    deviceType: String,
    createdAt: {
      type: Date,
      default: Date.now,
      expires: 604800 // 7 days
    }
  }],
  lastLogin: {
    type: Date,
    default: Date.now
  },
  isActive: {
    type: Boolean,
    default: true
  },
  emailVerified: {
    type: Boolean,
    default: false
  },
  phoneVerified: {
    type: Boolean,
    default: false
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Indexes for performance
userSchema.index({ email: 1 });
userSchema.index({ phone: 1 });
userSchema.index({ 'authTokens.token': 1 });

// Virtual for user's active bikes
userSchema.virtual('activeBikes', {
  ref: 'Bike',
  localField: '_id',
  foreignField: 'userId',
  match: { isActive: true }
});

// Hash PIN before saving
userSchema.pre('save', async function(next) {
  if (!this.isModified('pinHash')) return next();
  
  const saltRounds = parseInt(process.env.BCRYPT_SALT_ROUNDS) || 12;
  this.pinHash = await bcrypt.hash(this.pinHash, saltRounds);
  next();
});

// Instance method to check PIN
userSchema.methods.comparePin = async function(candidatePin) {
  return await bcrypt.compare(candidatePin, this.pinHash);
};

// Instance method to add auth token
userSchema.methods.addAuthToken = function(token, deviceId, deviceType) {
  this.authTokens.push({
    token,
    deviceId,
    deviceType,
    createdAt: new Date()
  });
  
  // Keep only last 5 tokens per user
  if (this.authTokens.length > 5) {
    this.authTokens = this.authTokens.slice(-5);
  }
  
  return this.save();
};

// Instance method to remove auth token
userSchema.methods.removeAuthToken = function(token) {
  this.authTokens = this.authTokens.filter(tokenObj => tokenObj.token !== token);
  return this.save();
};

// Static method to find user by credentials
userSchema.statics.findByCredentials = async function(email, pin) {
  const user = await this.findOne({ 
    email: email.toLowerCase(),
    isActive: true 
  });
  
  if (!user) {
    throw new Error('Invalid login credentials');
  }
  
  const isMatch = await user.comparePin(pin);
  if (!isMatch) {
    throw new Error('Invalid login credentials');
  }
  
  return user;
};

// Remove sensitive data from JSON output
userSchema.methods.toJSON = function() {
  const userObject = this.toObject();
  delete userObject.pinHash;
  delete userObject.authTokens;
  delete userObject.__v;
  return userObject;
};

module.exports = mongoose.model('User', userSchema);