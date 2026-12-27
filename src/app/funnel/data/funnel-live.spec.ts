import { HubLike, OpportunityCreated, SignalRFunnelLive, retryDelay } from './funnel-live';

/** Uma HubConnection falsa: o teste decide se `start` falha e dispara as mensagens. */
function fakeHub(failures = 0) {
  let created: ((message: OpportunityCreated) => void) | undefined;
  let reconnected: (() => void) | undefined;
  const calls = { built: 0, started: 0, stopped: 0, url: '', token: null as string | null };
  const hub: HubLike = {
    on: (_method, handler) => (created = handler),
    onreconnected: (handler) => (reconnected = handler),
    start: async () => {
      calls.started++;
      if (calls.started <= failures) throw new Error('offline');
    },
    stop: async () => void calls.stopped++,
  };
  return {
    calls,
    factory: async (url: string, token: () => string | null) => {
      calls.built++;
      calls.url = url;
      calls.token = token();
      return hub;
    },
    send: (message: OpportunityCreated) => created?.(message),
    reconnect: () => reconnected?.(),
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('SignalRFunnelLive', () => {
  afterEach(() => vi.useRealTimers());

  it('connects to the hub with the token and passes on what it hears', async () => {
    const hub = fakeHub();
    const heard: OpportunityCreated[] = [];
    let reconnections = 0;
    new SignalRFunnelLive('https://api', () => 'token', hub.factory).connect({
      created: (message) => heard.push(message),
      reconnected: () => reconnections++,
    });
    await settle();

    hub.send({ opportunityId: 'o1', postingId: 'p1' });
    hub.reconnect();

    expect(hub.calls.url).toBe('https://api/v1/live');
    expect(hub.calls.token).toBe('token');
    expect(heard).toEqual([{ opportunityId: 'o1', postingId: 'p1' }]);
    expect(reconnections).toBe(1);
  });

  it('retries a failed start with growing waits, then catches up', async () => {
    vi.useFakeTimers();
    const hub = fakeHub(2);
    let reconnections = 0;
    new SignalRFunnelLive('https://api', () => null, hub.factory).connect({
      created: () => undefined,
      reconnected: () => reconnections++,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(hub.calls.started).toBe(1);

    await vi.advanceTimersByTimeAsync(retryDelay(0));
    expect(hub.calls.started).toBe(2);
    await vi.advanceTimersByTimeAsync(retryDelay(1));

    expect(hub.calls.started).toBe(3);
    expect(hub.calls.built).toBe(1);
    expect(reconnections).toBe(1);
  });

  it('stops trying once closed', async () => {
    vi.useFakeTimers();
    const hub = fakeHub(5);
    const close = new SignalRFunnelLive('https://api', () => null, hub.factory).connect({
      created: () => undefined,
      reconnected: () => undefined,
    });
    await vi.advanceTimersByTimeAsync(0);

    close();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(hub.calls.started).toBe(1);
    expect(hub.calls.stopped).toBe(1);
  });

  it('stops a connection that opens after it was closed', async () => {
    const hub = fakeHub();
    const close = new SignalRFunnelLive('https://api', () => null, hub.factory).connect({
      created: () => undefined,
      reconnected: () => undefined,
    });
    close();
    await settle();

    expect(hub.calls.started).toBe(0);
  });

  it('waits at most 30 seconds between tries', () => {
    expect([0, 1, 2, 10].map(retryDelay)).toEqual([1_000, 2_000, 4_000, 30_000]);
  });
});
