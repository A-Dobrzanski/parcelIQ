exports.up = (pgm) => pgm.createExtension('postgis', { ifNotExists: true });
exports.down = (pgm) => pgm.dropExtension('postgis');
