import { Transition, isCorrection, reopenTarget } from './funnel.models';

describe('isCorrection', () => {
  it('is a move back to an earlier Status of the funnel', () => {
    expect(isCorrection('interview', 'applied')).toBe(true);
    expect(isCorrection('accepted', 'offer')).toBe(true);
  });

  it('is not a move forward, a discard or a reopen', () => {
    expect(isCorrection('applied', 'interview')).toBe(false);
    expect(isCorrection('applied', 'discarded')).toBe(false);
    expect(isCorrection('discarded', 'new')).toBe(false);
  });
});

describe('reopenTarget', () => {
  const step = (from: Transition['from'], to: Transition['to'], voided = false): Transition => ({
    id: `${from}-${to}`,
    from,
    to,
    at: '2026-12-01T00:00:00Z',
    actor: 'owner',
    voided,
  });

  it('is the Status before the last discard that stands', () => {
    expect(
      reopenTarget([
        step('new', 'discarded'),
        step('discarded', 'new'),
        step('new', 'applied'),
        step('applied', 'discarded'),
      ]),
    ).toBe('applied');
  });

  it('ignores a voided discard, and is null without history', () => {
    expect(reopenTarget([step('applied', 'discarded', true)])).toBeNull();
    expect(reopenTarget([])).toBeNull();
  });
});
