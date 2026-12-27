import { TestBed } from '@angular/core/testing';
import { ReminderSettingsDialog } from './reminder-settings-dialog';
import { FUNNEL_API, FunnelApi } from '../data/funnel-api';
import { FunnelStore } from '../data/funnel-store';
import { aJob, fakeFunnelApi } from '../data/funnel-testing';

describe('ReminderSettingsDialog', () => {
  afterEach(() => sessionStorage.clear());

  function signIn() {
    sessionStorage.setItem(
      'funnel.accessToken',
      JSON.stringify({ token: 'tok', expiresAt: Date.now() + 60_000 }),
    );
  }

  async function render(api: FunnelApi) {
    // jsdom has no showModal.
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
    TestBed.configureTestingModule({
      imports: [ReminderSettingsDialog],
      providers: [{ provide: FUNNEL_API, useValue: api }],
    });
    const store = TestBed.inject(FunnelStore);
    await store.load();
    await store.loadReminderSettings();
    const fixture = TestBed.createComponent(ReminderSettingsDialog);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, root: fixture.nativeElement as HTMLElement, store };
  }

  const input = (root: HTMLElement, name: string) =>
    root.querySelector(`input[name=${name}]`) as HTMLInputElement;

  async function submit(
    fixture: { whenStable(): Promise<unknown>; detectChanges(): void },
    root: HTMLElement,
  ) {
    root.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it("shows the owner's periods and saves both through the API", async () => {
    signIn();
    const saveReminderSettings = vi.fn(async (settings) => ({ kind: 'saved' as const, settings }));
    const getJobs = vi.fn(async () => [aJob({ stage: 'applied' })]);
    const { fixture, root, store } = await render(
      fakeFunnelApi([], {
        getJobs,
        getReminderSettings: async () => ({ followUpDays: 10, noResponseDays: 40 }),
        saveReminderSettings,
      }),
    );
    expect(input(root, 'followUpDays').value).toBe('10');
    expect(input(root, 'noResponseDays').value).toBe('40');

    input(root, 'followUpDays').value = '14';
    input(root, 'noResponseDays').value = '45';
    await submit(fixture, root);

    expect(saveReminderSettings).toHaveBeenCalledWith({ followUpDays: 14, noResponseDays: 45 });
    expect(store.returnDays()).toBe(14);
    // The due flags follow: the list is read again.
    expect(getJobs).toHaveBeenCalledTimes(2);
  });

  it('explains invalid values in the form without calling the API', async () => {
    signIn();
    const saveReminderSettings = vi.fn();
    const { fixture, root } = await render(fakeFunnelApi([], { saveReminderSettings }));

    input(root, 'followUpDays').value = '0';
    input(root, 'noResponseDays').value = '2.5';
    await submit(fixture, root);

    expect(saveReminderSettings).not.toHaveBeenCalled();
    expect(root.querySelector('#followUpDays-error')!.textContent).toContain('de 1 a 365');
    expect(root.querySelector('#noResponseDays-error')).not.toBeNull();
    expect(input(root, 'followUpDays').getAttribute('aria-invalid')).toBe('true');
  });

  it("shows the API's own reasons when it refuses a value", async () => {
    signIn();
    const { fixture, root } = await render(
      fakeFunnelApi([], {
        saveReminderSettings: async () => ({
          kind: 'invalid',
          errors: { noResponseDays: ['Between 1 and 365 days.'] },
        }),
      }),
    );

    await submit(fixture, root);

    expect(root.querySelector('#noResponseDays-error')!.textContent).toContain('Between 1 and 365');
  });

  it('processes the deadlines on demand and says how many were discarded', async () => {
    signIn();
    const processDeadlines = vi.fn(async () => ['a', 'b']);
    const { fixture, root } = await render(fakeFunnelApi([], { processDeadlines }));

    const button = [...root.querySelectorAll('button')].find((b) =>
      b.textContent!.includes('Processar'),
    )!;
    button.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(processDeadlines).toHaveBeenCalled();
    expect(root.querySelector('[role=status]')!.textContent).toContain('2 vagas descartadas');
  });

  it('shows the demonstration its own periods, read-only', async () => {
    const { root } = await render(
      fakeFunnelApi([], {
        getReminderSettings: async () => ({ followUpDays: 7, noResponseDays: 30 }),
      }),
    );

    expect(input(root, 'followUpDays').disabled).toBe(true);
    expect(input(root, 'noResponseDays').disabled).toBe(true);
    expect(root.querySelector('button[type=submit]')).toBeNull();
    expect(root.textContent).not.toContain('Processar');
    expect(root.textContent).toContain('demonstração');
  });
});
