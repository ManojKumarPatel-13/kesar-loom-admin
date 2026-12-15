'use strict';

const mongoose = require('mongoose');

const TYPES = ['Item Hold', 'Store Visit', 'Bridal Consultation', 'Bulk Order'];
const STATUSES = ['New', 'Contacted', 'Closed'];

const inquirySchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    phone: { type: String, required: true },
    inquiryType: { type: String, enum: TYPES },
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
    productCode: String,
    selectedSize: String,
    preferredDate: String,
    message: String,
    status: { type: String, enum: STATUSES, default: 'New' },
  },
  { timestamps: true }
);

const Inquiry = mongoose.models.Inquiry || mongoose.model('Inquiry', inquirySchema);
Inquiry.TYPES = TYPES;
Inquiry.STATUSES = STATUSES;

module.exports = Inquiry;
