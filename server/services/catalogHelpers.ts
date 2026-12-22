import { diffDocuments } from '../../src/domain/diff';
import { ActorRef } from '../../src/domain/mbr';
import { Actor } from '../repositories/audit';

export const asRef = (actor: Actor): ActorRef =>
  actor.userId ? { name: actor.fullName, userId: actor.userId } : actor.fullName;

export function changedOnly<T extends object>(before: T, after: T) {
  return diffDocuments(before, after);
}
