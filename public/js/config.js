// Rebrand for another retail client by editing this file only.
window.APP_CONFIG = {
  shopName: 'Kesar & Loom Textiles',
  currencySymbol: '₹',
  categories: ['Festive Wear', 'Bridal', 'Casuals', 'Fabrics'],

  // Must match the inquiry types used by the customer showroom.
  inquiryTypes: ['Item Hold', 'Store Visit', 'Bridal Consultation', 'Bulk Order'],

  // Live customer showroom (Project 1). Shown as a link in the dashboard header.
  // Set to '' to hide the link.
  storefrontUrl: 'https://kesar-loom.vercel.app',

  // Used to build WhatsApp links when a phone number has no country code.
  defaultCountryCode: '91',

  // Display-only demo helper. It does NOT affect backend auth: the account must
  // exist in MongoDB (see `npm run seed`) and is verified against AdminUser.
  // Set showDemoCredentials to false for a live client.
  showDemoCredentials: true,
  demoEmail: 'admin@kesarloom.com',
  demoPassword: 'Admin@12345',
};
