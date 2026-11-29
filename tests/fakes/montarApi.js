'use strict';
const express = require('express');
const UsuarioRepositoryEnMemoria = require('./UsuarioRepositoryEnMemoria');
const PasswordService = require('../../backend/src/infrastructure/auth/PasswordService');
const JwtService = require('../../backend/src/infrastructure/auth/JwtService');
const AuthService = require('../../backend/src/core/application/services/AuthService');
const LimitadorIntentos = require('../../backend/src/api/middlewares/limitador');
const CategoriaService = require('../../backend/src/core/application/services/CategoriaService');
const ProductoService = require('../../backend/src/core/application/services/ProductoService');
const ClienteService = require('../../backend/src/core/application/services/ClienteService');
const { crearApp } = require('../../backend/src/api/app');
const { autenticar, exigirRol } = require('../../backend/src/api/middlewares/auth.middleware');

/** Arma la API con repositorio en memoria y rutas de prueba protegidas por rol. */
async function montarApi({ usuarios = new UsuarioRepositoryEnMemoria(), limitador, expiraHoras = 8, catalogo, ventaService, facturacionService, serieService, extras } = {}) {
  const hasher = new PasswordService({ costo: 4 }); // costo bajo: solo para que las pruebas sean rápidas
  const tokens = new JwtService({ secreto: 's'.repeat(40), expiraHoras });
  const authService = new AuthService({ usuarios, hasher, tokens });
  limitador = limitador || new LimitadorIntentos();
  let servicios = {};
  if (catalogo) {
    const { categorias, productos, clientes } = catalogo;
    servicios = {
      categoriaService: new CategoriaService({ categorias }),
      productoService: new ProductoService({ productos, categorias, uow: catalogo.uow }),
      clienteService: new ClienteService({ clientes }),
    };
  }
  if (ventaService) servicios.ventaService = ventaService;
  if (facturacionService) Object.assign(servicios, { facturacionService, serieService });
  if (extras) Object.assign(servicios, extras);
  const app = crearApp({ pool: { query: async () => ({}) }, authService, limitador, ...servicios }, { log: { error() {} } });
  const servidor = app.listen(0);
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const llamar = async (metodo, ruta, { token, cuerpo, cabeceras } = {}) => {
    const r = await fetch(base + ruta, {
      method: metodo,
      headers: { 'content-type': 'application/json', ...(cabeceras || {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    });
    const texto = await r.text();
    return { estado: r.status, cuerpo: texto ? JSON.parse(texto) : null, cabeceras: r.headers };
  };
  const crearUsuario = async (nombreUsuario, clave, rol) =>
    usuarios.crear({ nombre: nombreUsuario, nombreUsuario, claveHash: await hasher.cifrar(clave), rol });
  /** Crea un usuario con ese rol y devuelve un token ya listo para usar. */
  const tokenDe = async (nombre, rol) => { await crearUsuario(nombre, 'Clave123', rol); return (await llamar('POST', '/api/auth/login', { cuerpo: { nombreUsuario: nombre, clave: 'Clave123' } })).cuerpo.token; };
  return { base, llamar, tokenDe, usuarios, crearUsuario, tokens, authService, cerrar: () => servidor.close() };
}
module.exports = { montarApi };
