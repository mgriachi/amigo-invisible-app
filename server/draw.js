// Algoritmo del sorteo del Amigo Invisible.
//
// Se busca una permutación de los participantes sin puntos fijos (un "desarreglo"):
//   - cada persona regala a exactamente una persona,
//   - cada persona recibe de exactamente una persona,
//   - nadie se saca a sí mismo.
// Se baraja con Fisher-Yates usando aleatoriedad criptográfica y se repite hasta que
// no haya puntos fijos. Así todos los desarreglos posibles tienen la misma probabilidad.
import { randomInt } from 'node:crypto';

/** Baraja (Fisher-Yates) una copia del arreglo con aleatoriedad criptográfica. */
export function shuffled(items) {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Genera las asignaciones para una lista de ids de participantes.
 * @param {number[]} ids ids únicos (mínimo 2)
 * @returns {{giver:number, receiver:number}[]}
 */
export function generateAssignments(ids) {
  if (!Array.isArray(ids) || new Set(ids).size !== ids.length) {
    throw new Error('Los participantes deben ser únicos.');
  }
  if (ids.length < 2) {
    throw new Error('Se necesitan al menos 2 participantes.');
  }
  const MAX_TRIES = 100000;
  for (let t = 0; t < MAX_TRIES; t++) {
    const perm = shuffled(ids);
    if (perm.every((receiver, i) => receiver !== ids[i])) {
      const pairs = ids.map((giver, i) => ({ giver, receiver: perm[i] }));
      assertValidAssignments(ids, pairs);
      return pairs;
    }
  }
  throw new Error('No se pudo generar un sorteo válido.');
}

/**
 * Verifica TODAS las condiciones del sorteo. Lanza un error si alguna falla.
 */
export function assertValidAssignments(ids, pairs) {
  const set = new Set(ids);
  if (pairs.length !== ids.length) {
    throw new Error('La cantidad de asignaciones no coincide con la de participantes.');
  }
  const givers = new Set();
  const receivers = new Set();
  for (const { giver, receiver } of pairs) {
    if (!set.has(giver) || !set.has(receiver)) throw new Error('Asignación con un participante inexistente.');
    if (giver === receiver) throw new Error('Alguien se asignó a sí mismo.');
    if (givers.has(giver)) throw new Error('Alguien regala más de una vez.');
    if (receivers.has(receiver)) throw new Error('Alguien recibe más de un regalo.');
    givers.add(giver);
    receivers.add(receiver);
  }
  if (givers.size !== ids.length || receivers.size !== ids.length) {
    throw new Error('Hay participantes sin asignar.');
  }
}
