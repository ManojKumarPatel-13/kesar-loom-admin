'use strict';

const mongoose = require('mongoose');

const productSchema = new mongoose.Schema(
  {
    code: { type: String, unique: true },
    title: String,
    category: String,
    price: Number,
    fabric: String,
    description: String,
    sizes: [String],
    imageUrl: String,
    inStock: { type: Boolean, default: true },
    featured: { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = mongoose.models.Product || mongoose.model('Product', productSchema);
