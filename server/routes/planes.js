const express = require('express');
const db = require('../config/db');
const { asyncHandler, escapeLike, isUuid } = require('../utils/helpers');

const router = express.Router();

// Valida :id como UUID
router.param('id', (req, res, next, id) => {
  if (!isUuid(id)) return res.status(400).json({ error: 'ID de plan inválido' });
  return next();
});

/**
 * Normaliza y valida el payload de un plan
 */
function validatePlanPayload(body = {}) {
  const errors = {};
  const nombre = String(body.nombre ?? '').trim();
  const descripcion = String(body.descripcion ?? '').trim();
  const precioRaw = body.precio;
  const precio = typeof precioRaw === 'string'
    ? Number(precioRaw.trim().replace(',', '.'))
    : Number(precioRaw);
  const imagen_url = String(body.imagen_url ?? '').trim() || null;
  const estado = body.estado === 'Inactivo' ? 'Inactivo' : 'Activo';

  let beneficios = [];
  if (Array.isArray(body.beneficios)) {
    beneficios = body.beneficios.map((b) => String(b).trim()).filter(Boolean);
  } else if (typeof body.beneficios === 'string' && body.beneficios.trim()) {
    try {
      const parsed = JSON.parse(body.beneficios);
      if (Array.isArray(parsed)) {
        beneficios = parsed.map((b) => String(b).trim()).filter(Boolean);
      } else {
        beneficios = body.beneficios.split('\n').map((b) => b.trim()).filter(Boolean);
      }
    } catch {
      beneficios = body.beneficios.split('\n').map((b) => b.trim()).filter(Boolean);
    }
  }

  if (!nombre) {
    errors.nombre = 'El nombre del plan es obligatorio';
  } else if (nombre.length > 50) {
    // Alineado con socios.plan y pagos.plan_abonado (VARCHAR(50) en PostgreSQL)
    errors.nombre = 'El nombre no puede superar los 50 caracteres';
  }

  if (precioRaw === undefined || precioRaw === null || precioRaw === '' || Number.isNaN(precio) || precio < 0) {
    errors.precio = 'El precio debe ser un número válido mayor o igual a 0';
  }

  const precioFinal = Number.isNaN(precio) ? 0 : Math.round(precio * 100) / 100;

  return {
    errors,
    data: {
      nombre,
      descripcion: descripcion || null,
      precio: precioFinal,
      beneficios,
      imagen_url,
      estado,
    },
  };
}

const SOCIOS_COUNT_JOIN = `
  LEFT JOIN (
    SELECT
      LOWER(TRIM(plan)) AS plan_key,
      COUNT(*)::int AS socios_count,
      COUNT(*) FILTER (WHERE estado = 'Activo')::int AS socios_activos_count
    FROM socios
    GROUP BY LOWER(TRIM(plan))
  ) sc ON sc.plan_key = LOWER(TRIM(p.nombre))
`;

const PLAN_SELECT_FIELDS = `
  p.id,
  p.nombre,
  p.descripcion,
  p.precio::float AS precio,
  p.beneficios,
  p.imagen_url,
  p.estado,
  p.orden,
  p.created_at,
  p.updated_at,
  COALESCE(sc.socios_count, 0)::int AS socios_count,
  COALESCE(sc.socios_activos_count, 0)::int AS socios_activos_count
`;

/**
 * GET /api/admin/planes
 * Lista planes con soporte de búsqueda, filtro por estado y cantidad de socios asociados
 */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const search = String(req.query.search ?? '').trim().slice(0, 100);
    const estado = String(req.query.estado ?? '').trim();

    const where = [];
    const params = [];

    if (search) {
      params.push(`%${escapeLike(search)}%`);
      where.push(`(p.nombre ILIKE $${params.length} OR p.descripcion ILIKE $${params.length})`);
    }

    if (estado === 'Activo') {
      where.push(`p.estado = 'Activo'`);
    } else if (estado === 'Inactivo') {
      where.push(`p.estado = 'Inactivo'`);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const sql = `
      SELECT ${PLAN_SELECT_FIELDS}
      FROM planes p
      ${SOCIOS_COUNT_JOIN}
      ${whereSql}
      ORDER BY p.orden ASC, p.created_at ASC
    `;

    const { rows } = await db.query(sql, params);

    // Contadores para filtros
    const counts = await db.query(`
      SELECT 
        COUNT(*)::int AS total,
        COUNT(CASE WHEN estado = 'Activo' THEN 1 END)::int AS activos,
        COUNT(CASE WHEN estado = 'Inactivo' THEN 1 END)::int AS inactivos
      FROM planes
    `);

    res.json({
      planes: rows,
      meta: counts.rows[0] || { total: rows.length, activos: rows.length, inactivos: 0 },
    });
  })
);

/**
 * GET /api/admin/planes/:id/uso
 * Verifica en tiempo real cuántos socios usan este plan y qué planes activos hay disponibles para reasignación
 */
router.get(
  '/:id/uso',
  asyncHandler(async (req, res) => {
    const planRes = await db.query(
      `SELECT id, nombre, precio::float AS precio, estado
       FROM planes
       WHERE id = $1`,
      [req.params.id]
    );
    if (!planRes.rows.length) {
      return res.status(404).json({ error: 'Plan no encontrado' });
    }
    const plan = planRes.rows[0];

    const [countsRes, muestraRes, destinosRes] = await Promise.all([
      db.query(
        `SELECT
           COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE estado = 'Activo')::int AS activos
         FROM socios
         WHERE LOWER(TRIM(plan)) = LOWER(TRIM($1))`,
        [plan.nombre]
      ),
      db.query(
        `SELECT id, dni, nombre, apellido, estado
         FROM socios
         WHERE LOWER(TRIM(plan)) = LOWER(TRIM($1))
         ORDER BY (estado = 'Activo') DESC, created_at DESC
         LIMIT 5`,
        [plan.nombre]
      ),
      db.query(
        `SELECT id, nombre, precio::float AS precio
         FROM planes
         WHERE estado = 'Activo' AND id != $1
         ORDER BY orden ASC, created_at ASC`,
        [plan.id]
      ),
    ]);

    res.json({
      plan,
      sociosCount: countsRes.rows[0]?.total ?? 0,
      sociosActivosCount: countsRes.rows[0]?.activos ?? 0,
      sociosMuestra: muestraRes.rows,
      planesDestino: destinosRes.rows,
    });
  })
);

/**
 * GET /api/admin/planes/:id
 * Detalle de un plan específico
 */
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const { rows } = await db.query(
      `SELECT ${PLAN_SELECT_FIELDS}
       FROM planes p
       ${SOCIOS_COUNT_JOIN}
       WHERE p.id = $1`,
      [req.params.id]
    );

    if (!rows.length) {
      return res.status(404).json({ error: 'Plan no encontrado' });
    }

    res.json(rows[0]);
  })
);

/**
 * POST /api/admin/planes
 * Crea un nuevo plan
 */
router.post(
  '/',
  asyncHandler(async (req, res) => {
    const { errors, data } = validatePlanPayload(req.body);
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ error: 'Datos inválidos', detalles: errors });
    }

    // Verificar si ya existe un plan con el mismo nombre (case insensitive)
    const existing = await db.query('SELECT id FROM planes WHERE LOWER(TRIM(nombre)) = LOWER(TRIM($1))', [data.nombre]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'Ya existe un plan con este nombre', detalles: { nombre: 'Nombre ya utilizado' } });
    }

    // Calcular próximo orden
    const maxOrderRes = await db.query('SELECT COALESCE(MAX(orden), 0) + 1 AS next_order FROM planes');
    const orden = maxOrderRes.rows[0].next_order;

    const insertSql = `
      INSERT INTO planes (nombre, descripcion, precio, beneficios, imagen_url, estado, orden)
      VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)
      RETURNING id, nombre, descripcion, precio::float AS precio, beneficios, imagen_url, estado, orden, created_at, updated_at,
                0::int AS socios_count, 0::int AS socios_activos_count
    `;

    const { rows } = await db.query(insertSql, [
      data.nombre,
      data.descripcion,
      data.precio,
      JSON.stringify(data.beneficios),
      data.imagen_url,
      data.estado,
      orden,
    ]);

    res.status(201).json(rows[0]);
  })
);

/**
 * PUT /api/admin/planes/:id
 * Actualiza completamente un plan existente y sincroniza socios.plan si cambió el nombre
 */
router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const { errors, data } = validatePlanPayload(req.body);
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ error: 'Datos inválidos', detalles: errors });
    }

    const client = await db.pool.connect();
    try {
      await client.query('BEGIN');

      // Bloquear fila del plan para actualización consistente
      const target = await client.query('SELECT id, nombre FROM planes WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!target.rows.length) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Plan no encontrado' });
      }
      const nombreAnterior = target.rows[0].nombre;

      // Verificar unicidad de nombre excluyendo el actual
      const conflict = await client.query(
        'SELECT id FROM planes WHERE LOWER(TRIM(nombre)) = LOWER(TRIM($1)) AND id != $2',
        [data.nombre, req.params.id]
      );
      if (conflict.rows.length > 0) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Ya existe otro plan con este nombre', detalles: { nombre: 'Nombre ya utilizado' } });
      }

      const updateSql = `
        UPDATE planes
        SET nombre = $1,
            descripcion = $2,
            precio = $3,
            beneficios = $4::jsonb,
            imagen_url = $5,
            estado = $6,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $7
        RETURNING id, nombre, descripcion, precio::float AS precio, beneficios, imagen_url, estado, orden, created_at, updated_at
      `;

      const { rows } = await client.query(updateSql, [
        data.nombre,
        data.descripcion,
        data.precio,
        JSON.stringify(data.beneficios),
        data.imagen_url,
        data.estado,
        req.params.id,
      ]);

      // Si cambió el nombre del plan, actualizamos los socios asociados para no dejar referencias huérfanas
      if (nombreAnterior !== data.nombre) {
        await client.query(
          'UPDATE socios SET plan = $1 WHERE LOWER(TRIM(plan)) = LOWER(TRIM($2))',
          [data.nombre, nombreAnterior]
        );
      }

      const countsRes = await client.query(
        `SELECT
           COUNT(*)::int AS socios_count,
           COUNT(*) FILTER (WHERE estado = 'Activo')::int AS socios_activos_count
         FROM socios
         WHERE LOWER(TRIM(plan)) = LOWER(TRIM($1))`,
        [data.nombre]
      );

      await client.query('COMMIT');

      res.json({
        ...rows[0],
        socios_count: countsRes.rows[0]?.socios_count ?? 0,
        socios_activos_count: countsRes.rows[0]?.socios_activos_count ?? 0,
      });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  })
);

/**
 * PATCH /api/admin/planes/:id/estado
 * Alterna el estado (Activo <-> Inactivo) o establece el valor recibido
 */
router.patch(
  '/:id/estado',
  asyncHandler(async (req, res) => {
    const { rows: current } = await db.query('SELECT id, estado FROM planes WHERE id = $1', [req.params.id]);
    if (!current.length) {
      return res.status(404).json({ error: 'Plan no encontrado' });
    }

    let nuevoEstado;
    if (req.body && (req.body.estado === 'Activo' || req.body.estado === 'Inactivo')) {
      nuevoEstado = req.body.estado;
    } else {
      nuevoEstado = current[0].estado === 'Activo' ? 'Inactivo' : 'Activo';
    }

    const { rows } = await db.query(
      `UPDATE planes p
       SET estado = $1, updated_at = CURRENT_TIMESTAMP
       WHERE p.id = $2
       RETURNING p.id, p.nombre, p.descripcion, p.precio::float AS precio, p.beneficios, p.imagen_url, p.estado, p.orden, p.created_at, p.updated_at,
                 (SELECT COUNT(*)::int FROM socios s WHERE LOWER(TRIM(s.plan)) = LOWER(TRIM(p.nombre))) AS socios_count,
                 (SELECT COUNT(*)::int FROM socios s WHERE LOWER(TRIM(s.plan)) = LOWER(TRIM(p.nombre)) AND s.estado = 'Activo') AS socios_activos_count`,
      [nuevoEstado, req.params.id]
    );

    res.json(rows[0]);
  })
);

/**
 * DELETE /api/admin/planes/:id
 * Elimina un plan de forma transaccional.
 * - Si tiene socios asociados y no se indica `reasignarPlanId`, bloquea con 409 Conflict.
 * - Si se indica `reasignarPlanId` (UUID de otro plan Activo), reasigna todos los socios y elimina el plan atómicamente.
 */
router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const rawTargetId =
      req.query?.reasignarPlanId ??
      req.body?.reasignar_plan_id ??
      req.body?.reasignarPlanId ??
      '';
    const reasignarPlanId = String(rawTargetId).trim();

    if (reasignarPlanId) {
      if (!isUuid(reasignarPlanId)) {
        return res.status(400).json({ error: 'El plan de destino seleccionado no tiene un ID válido' });
      }
      if (reasignarPlanId.toLowerCase() === req.params.id.toLowerCase()) {
        return res.status(400).json({ error: 'No podés reasignar los socios al mismo plan que vas a eliminar' });
      }
    }

    const client = await db.pool.connect();
    try {
      await client.query('BEGIN');

      // Bloqueamos los planes involucrados en orden determinístico por UUID para evitar deadlocks
      const idsToLock = reasignarPlanId ? [req.params.id, reasignarPlanId] : [req.params.id];
      const lockedPlanesRes = await client.query(
        'SELECT id, nombre, estado FROM planes WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE',
        [idsToLock]
      );

      const planAEliminar = lockedPlanesRes.rows.find(
        (p) => p.id.toLowerCase() === req.params.id.toLowerCase()
      );
      if (!planAEliminar) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Plan no encontrado' });
      }

      // Bloqueamos los socios asociados a este plan mientras dura la verificación / migración
      const sociosRes = await client.query(
        'SELECT id FROM socios WHERE LOWER(TRIM(plan)) = LOWER(TRIM($1)) FOR UPDATE',
        [planAEliminar.nombre]
      );
      const sociosAsociados = sociosRes.rowCount;

      let planDestino = null;

      if (sociosAsociados > 0) {
        if (!reasignarPlanId) {
          await client.query('ROLLBACK');
          return res.status(409).json({
            error: `No se puede eliminar el plan "${planAEliminar.nombre}" porque está asignado a ${sociosAsociados} ${
              sociosAsociados === 1 ? 'socio' : 'socios'
            }. Desactivalo o reasigná los socios a otro plan activo.`,
            code: 'PLAN_IN_USE',
            sociosAsociados,
          });
        }

        planDestino = lockedPlanesRes.rows.find(
          (p) => p.id.toLowerCase() === reasignarPlanId.toLowerCase()
        );
        if (!planDestino) {
          await client.query('ROLLBACK');
          return res.status(404).json({ error: 'El plan de destino seleccionado no existe' });
        }
        if (planDestino.estado !== 'Activo') {
          await client.query('ROLLBACK');
          return res.status(400).json({
            error: `El plan "${planDestino.nombre}" está inactivo. Elegí un plan activo para reasignar a los socios.`,
          });
        }
        if (planDestino.nombre.length > 50) {
          await client.query('ROLLBACK');
          return res.status(400).json({
            error: 'El nombre del plan de destino supera los 50 caracteres permitidos en socios',
          });
        }

        await client.query(
          'UPDATE socios SET plan = $1 WHERE LOWER(TRIM(plan)) = LOWER(TRIM($2))',
          [planDestino.nombre, planAEliminar.nombre]
        );
      }

      const { rows } = await client.query(
        'DELETE FROM planes WHERE id = $1 RETURNING id, nombre',
        [planAEliminar.id]
      );

      await client.query('COMMIT');

      return res.json({
        ok: true,
        eliminado: rows[0],
        sociosReasignados: sociosAsociados,
        planDestino: planDestino ? { id: planDestino.id, nombre: planDestino.nombre } : null,
      });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  })
);

module.exports = router;
