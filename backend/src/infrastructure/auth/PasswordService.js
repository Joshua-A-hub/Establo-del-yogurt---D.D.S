'use strict';
const bcrypt = require('bcryptjs');

/** Adaptador de IPasswordHasher con bcrypt (RNF-03). El hash lleva su propia sal. */
class PasswordService {
  constructor({ costo = 10 } = {}) { this.costo = costo; }
  cifrar(clave) { return bcrypt.hash(clave, this.costo); }
  verificar(clave, hash) { return bcrypt.compare(clave, hash); }
}
module.exports = PasswordService;
