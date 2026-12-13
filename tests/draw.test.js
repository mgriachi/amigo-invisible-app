import test from 'node:test';
import assert from 'node:assert/strict';
import { generateAssignments, assertValidAssignments } from '../server/draw.js';

test('el sorteo cumple todas las condiciones para n = 2..60 (muchas corridas)', () => {
  for (let n = 2; n <= 60; n++) {
    const ids = Array.from({ length: n }, (_, i) => 100 + i);
    const runs = n <= 10 ? 3000 : 300;
    for (let r = 0; r < runs; r++) {
      const pairs = generateAssignments(ids);
      assert.equal(pairs.length, n, 'cantidad exacta de asignaciones');
      assert.equal(new Set(pairs.map((p) => p.giver)).size, n, 'cada uno regala una vez');
      assert.equal(new Set(pairs.map((p) => p.receiver)).size, n, 'cada uno recibe una vez');
      assert.ok(pairs.every((p) => p.giver !== p.receiver), 'nadie se saca a sí mismo');
      assertValidAssignments(ids, pairs);
    }
  }
});

test('n = 200 también es válido', () => {
  const ids = Array.from({ length: 200 }, (_, i) => i + 1);
  assertValidAssignments(ids, generateAssignments(ids));
});

test('con 2 participantes se intercambian; con 3 hay 2 sorteos posibles y salen ambos', () => {
  const two = generateAssignments([1, 2]);
  assert.deepEqual(two.map((p) => [p.giver, p.receiver]).sort(), [[1, 2], [2, 1]]);

  const seen = new Set();
  for (let i = 0; i < 500; i++) {
    seen.add(
      generateAssignments([1, 2, 3])
        .map((p) => p.receiver)
        .join(',')
    );
  }
  assert.deepEqual([...seen].sort(), ['2,3,1', '3,1,2']);
});

test('la distribución es razonablemente uniforme (n = 4 => 9 desarreglos)', () => {
  const counts = new Map();
  const N = 18000;
  for (let i = 0; i < N; i++) {
    const key = generateAssignments([1, 2, 3, 4]).map((p) => p.receiver).join('');
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  assert.equal(counts.size, 9);
  for (const c of counts.values()) assert.ok(Math.abs(c - N / 9) < 300, `desvío grande: ${c}`);
});

test('el validador detecta asignaciones inválidas', () => {
  const ids = [1, 2, 3];
  assert.throws(() => assertValidAssignments(ids, [{ giver: 1, receiver: 1 }, { giver: 2, receiver: 3 }, { giver: 3, receiver: 2 }]), /sí mismo/);
  assert.throws(() => assertValidAssignments(ids, [{ giver: 1, receiver: 3 }, { giver: 2, receiver: 3 }, { giver: 3, receiver: 1 }]), /más de un regalo/);
  assert.throws(() => assertValidAssignments(ids, [{ giver: 1, receiver: 2 }, { giver: 1, receiver: 3 }, { giver: 3, receiver: 1 }]), /más de una vez/);
  assert.throws(() => assertValidAssignments(ids, [{ giver: 1, receiver: 2 }, { giver: 2, receiver: 3 }]), /cantidad/);
  assert.throws(() => generateAssignments([1]), /al menos 2/);
  assert.throws(() => generateAssignments([1, 1, 2]), /únicos/);
});
