import Cmi5, { type PassOptions, type SendStatementOptions } from '@xapi/cmi5';

import { type UnitVerb, unitStatementId } from './unitStatementId';

type Transform = NonNullable<SendStatementOptions['transform']>;

function addUnitId(
  client: Cmi5,
  verb: UnitVerb,
  change?: Transform,
): Transform {
  return (statement) => ({
    ...(change ? change(statement) : statement),
    id: unitStatementId(client.getLaunchParameters(), verb),
  });
}

/** The client of the player. It gives each result of the unit a fixed id. */
export class PlayerCmi5 extends Cmi5 {
  override pass(
    score?: Parameters<Cmi5['pass']>[0],
    options?: PassOptions,
  ): ReturnType<Cmi5['pass']> {
    const transform = addUnitId(this, 'passed', options?.transform);
    return super.pass(score, { ...options, transform });
  }

  override complete(
    options?: SendStatementOptions,
  ): ReturnType<Cmi5['complete']> {
    const transform = addUnitId(this, 'completed', options?.transform);
    return super.complete({ ...options, transform });
  }
}
