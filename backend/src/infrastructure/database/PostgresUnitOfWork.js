'use strict';
const { AsyncLocalStorage } = require('node:async_hooks');

/**
 * IUnitOfWork: ejecuta un caso de uso en UNA transacción con una conexión
 * propia de la solicitud. La conexión viaja en AsyncLocalStorage, de modo que
 * los repositorios la usan sin recibirla como parámetro y dos solicitudes
 * simultáneas nunca comparten transacción (RNF-22).
 *
 * Al abrir la transacción deja el usuario en app.usuario_id (SET LOCAL), que es
 * de donde los disparadores de auditoría toman quién hizo cada cambio (RN-20).
 */
class PostgresUnitOfWork {
  constructor(pool) { this.pool = pool; this.almacen = new AsyncLocalStorage(); }

  /** Conexión de la transacción en curso o, fuera de una, el pool. */
  conexion() { return this.almacen.getStore() || this.pool; }

  async ejecutar(trabajo, { usuarioId } = {}) {
    if (this.almacen.getStore()) return trabajo(); // ya hay transacción: se une a ella
    const cliente = await this.pool.connect();
    try {
      await cliente.query('BEGIN');
      if (usuarioId != null) await cliente.query("SELECT set_config('app.usuario_id', $1, true)", [String(usuarioId)]);
      const resultado = await this.almacen.run(cliente, trabajo);
      await cliente.query('COMMIT');
      return resultado;
    } catch (e) {
      try { await cliente.query('ROLLBACK'); } catch { /* la conexión ya estaba rota */ }
      throw e;
    } finally {
      cliente.release();
    }
  }
}
module.exports = PostgresUnitOfWork;
