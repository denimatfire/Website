const mongoose = require('mongoose');

const serviceSchema = new mongoose.Schema({
  bookingId: {
    type: String,
    unique: true,
    required: [true, 'Booking ID is required']
  },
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
  serviceCenter: {
    id: {
      type: String,
      required: [true, 'Service center ID is required']
    },
    name: {
      type: String,
      required: [true, 'Service center name is required']
    },
    address: {
      street: String,
      city: String,
      state: String,
      pincode: String,
      country: { type: String, default: 'India' }
    },
    contact: {
      phone: String,
      email: String
    },
    location: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point'
      },
      coordinates: [Number] // [longitude, latitude]
    },
    rating: {
      type: Number,
      min: 1,
      max: 5,
      default: 5
    }
  },
  serviceType: {
    type: String,
    required: [true, 'Service type is required'],
    enum: [
      'general_service',
      'oil_change',
      'brake_service',
      'tire_replacement',
      'battery_replacement',
      'chain_maintenance',
      'engine_tune_up',
      'electrical_repair',
      'body_repair',
      'accident_repair',
      'warranty_service',
      'recall_service',
      'inspection',
      'custom_modification'
    ]
  },
  servicePackage: {
    name: String,
    description: String,
    includedServices: [String],
    estimatedDuration: Number, // in hours
    price: {
      base: Number,
      tax: Number,
      total: Number,
      currency: { type: String, default: 'INR' }
    }
  },
  scheduledDate: {
    type: Date,
    required: [true, 'Scheduled date is required']
  },
  timeSlot: {
    start: String, // "09:00"
    end: String,   // "11:00"
    duration: Number // in minutes
  },
  priority: {
    type: String,
    enum: ['low', 'normal', 'high', 'urgent'],
    default: 'normal'
  },
  status: {
    type: String,
    enum: [
      'requested',
      'confirmed',
      'in_progress',
      'completed',
      'cancelled',
      'no_show',
      'rescheduled'
    ],
    default: 'requested'
  },
  odometer: {
    type: Number,
    min: 0
  },
  issues: [{
    category: String,
    description: String,
    severity: {
      type: String,
      enum: ['low', 'medium', 'high'],
      default: 'medium'
    },
    reported: {
      type: Boolean,
      default: true
    }
  }],
  workPerformed: [{
    service: String,
    description: String,
    partsUsed: [{
      partNumber: String,
      partName: String,
      quantity: Number,
      price: Number,
      warranty: String
    }],
    laborHours: Number,
    laborCost: Number,
    technician: {
      id: String,
      name: String
    },
    completedAt: Date
  }],
  invoice: {
    invoiceNumber: String,
    items: [{
      type: { type: String, enum: ['service', 'part'] },
      description: String,
      quantity: Number,
      unitPrice: Number,
      totalPrice: Number
    }],
    subtotal: Number,
    tax: Number,
    discount: Number,
    total: Number,
    paymentStatus: {
      type: String,
      enum: ['pending', 'paid', 'partial', 'refunded'],
      default: 'pending'
    },
    paymentMethod: String,
    paidAt: Date
  },
  feedback: {
    rating: {
      type: Number,
      min: 1,
      max: 5
    },
    comment: String,
    serviceQuality: Number,
    staffBehavior: Number,
    timeliness: Number,
    valueForMoney: Number,
    submittedAt: Date
  },
  warranty: {
    provided: {
      type: Boolean,
      default: false
    },
    duration: Number, // in months
    description: String,
    validUntil: Date
  },
  reminders: [{
    type: {
      type: String,
      enum: ['confirmation', 'day_before', 'hour_before', 'follow_up']
    },
    sent: {
      type: Boolean,
      default: false
    },
    sentAt: Date,
    channel: {
      type: String,
      enum: ['sms', 'email', 'push'],
      default: 'push'
    }
  }],
  notes: String,
  internalNotes: String, // For service center use
  estimatedCompletionTime: Date,
  actualCompletionTime: Date,
  pickupDelivery: {
    required: {
      type: Boolean,
      default: false
    },
    pickup: {
      address: String,
      scheduledTime: Date,
      actualTime: Date,
      status: String
    },
    delivery: {
      address: String,
      scheduledTime: Date,
      actualTime: Date,
      status: String
    },
    charges: Number
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Indexes for efficient queries
serviceSchema.index({ userId: 1, scheduledDate: -1 });
serviceSchema.index({ bikeId: 1, scheduledDate: -1 });
serviceSchema.index({ bookingId: 1 });
serviceSchema.index({ 'serviceCenter.id': 1, scheduledDate: 1 });
serviceSchema.index({ status: 1, scheduledDate: 1 });
serviceSchema.index({ 'serviceCenter.location': '2dsphere' });

// Virtual for service duration
serviceSchema.virtual('serviceDuration').get(function() {
  if (this.actualCompletionTime && this.createdAt) {
    return Math.floor((this.actualCompletionTime - this.createdAt) / (1000 * 60)); // minutes
  }
  return null;
});

// Virtual for days until service
serviceSchema.virtual('daysUntilService').get(function() {
  if (this.scheduledDate) {
    const diffTime = this.scheduledDate - new Date();
    return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  }
  return null;
});

// Pre-save middleware to generate booking ID
serviceSchema.pre('save', function(next) {
  if (this.isNew && !this.bookingId) {
    const timestamp = Date.now().toString(36);
    const random = Math.random().toString(36).substring(2, 6);
    this.bookingId = `RE${timestamp}${random}`.toUpperCase();
  }
  next();
});

// Instance method to confirm booking
serviceSchema.methods.confirm = function(estimatedCompletionTime) {
  this.status = 'confirmed';
  if (estimatedCompletionTime) {
    this.estimatedCompletionTime = estimatedCompletionTime;
  }
  return this.save();
};

// Instance method to start service
serviceSchema.methods.startService = function() {
  this.status = 'in_progress';
  return this.save();
};

// Instance method to complete service
serviceSchema.methods.completeService = function(workPerformed, invoice) {
  this.status = 'completed';
  this.actualCompletionTime = new Date();
  if (workPerformed) this.workPerformed = workPerformed;
  if (invoice) this.invoice = invoice;
  return this.save();
};

// Instance method to cancel service
serviceSchema.methods.cancel = function(reason) {
  this.status = 'cancelled';
  this.notes = reason ? `Cancelled: ${reason}` : 'Cancelled by user';
  return this.save();
};

// Instance method to reschedule service
serviceSchema.methods.reschedule = function(newDate, newTimeSlot) {
  this.scheduledDate = newDate;
  if (newTimeSlot) this.timeSlot = newTimeSlot;
  this.status = 'rescheduled';
  return this.save();
};

// Instance method to add work performed
serviceSchema.methods.addWork = function(workItem) {
  this.workPerformed.push({
    ...workItem,
    completedAt: new Date()
  });
  return this.save();
};

// Instance method to submit feedback
serviceSchema.methods.submitFeedback = function(feedbackData) {
  this.feedback = {
    ...feedbackData,
    submittedAt: new Date()
  };
  return this.save();
};

// Static method to find upcoming services
serviceSchema.statics.findUpcoming = function(userId, days = 7) {
  const startDate = new Date();
  const endDate = new Date();
  endDate.setDate(endDate.getDate() + days);
  
  return this.find({
    userId,
    scheduledDate: { $gte: startDate, $lte: endDate },
    status: { $in: ['confirmed', 'requested'] }
  }).sort({ scheduledDate: 1 });
};

// Static method to find service history
serviceSchema.statics.findHistory = function(userId, limit = 10) {
  return this.find({
    userId,
    status: 'completed'
  }).sort({ actualCompletionTime: -1 }).limit(limit);
};

// Static method to find services by service center
serviceSchema.statics.findByServiceCenter = function(serviceCenterId, date) {
  const startDate = new Date(date);
  const endDate = new Date(date);
  endDate.setDate(endDate.getDate() + 1);
  
  return this.find({
    'serviceCenter.id': serviceCenterId,
    scheduledDate: { $gte: startDate, $lt: endDate },
    status: { $ne: 'cancelled' }
  }).sort({ 'timeSlot.start': 1 });
};

// Static method to check availability
serviceSchema.statics.checkAvailability = function(serviceCenterId, date, timeSlot) {
  const startDate = new Date(date);
  const endDate = new Date(date);
  endDate.setDate(endDate.getDate() + 1);
  
  return this.countDocuments({
    'serviceCenter.id': serviceCenterId,
    scheduledDate: { $gte: startDate, $lt: endDate },
    'timeSlot.start': timeSlot.start,
    status: { $in: ['confirmed', 'requested', 'in_progress'] }
  });
};

module.exports = mongoose.model('Service', serviceSchema);