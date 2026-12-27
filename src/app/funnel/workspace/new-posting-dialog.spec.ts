import { TestBed } from '@angular/core/testing';
import { NewPostingDialog } from './new-posting-dialog';
import { FunnelStore } from '../data/funnel-store';
import { Registration } from '../funnel.models';

describe('NewPostingDialog', () => {
  const register = vi.fn<() => Promise<Registration>>();

  beforeAll(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
  });

  beforeEach(() => {
    register.mockReset();
    TestBed.configureTestingModule({
      providers: [{ provide: FunnelStore, useValue: { register } }],
    });
  });

  async function fillAndSubmit() {
    const fixture = TestBed.createComponent(NewPostingDialog);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const set = (name: string, value: string) =>
      ((root.querySelector(`[name=${name}]`) as HTMLInputElement).value = value);
    set('title', 'Backend .NET');
    set('company', 'Acme');
    set('url', 'example.com/job');
    set('workMode', 'remote');
    set('terms', 'C#, SQL');
    const registered = vi.fn();
    fixture.componentInstance.registered.subscribe(registered);
    root.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    return { root, registered };
  }

  it('sends the posting and reports the new Opportunity', async () => {
    register.mockResolvedValue({ kind: 'created', id: 'new-id' });

    const { registered } = await fillAndSubmit();

    expect(register).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Backend .NET', workMode: 'remote', terms: ['C#', 'SQL'] }),
    );
    expect(registered).toHaveBeenCalledWith({ id: 'new-id', existing: false });
  });

  it('reports an Opportunity the funnel already had', async () => {
    register.mockResolvedValue({ kind: 'existing', id: 'old-id' });

    const { registered } = await fillAndSubmit();

    expect(registered).toHaveBeenCalledWith({ id: 'old-id', existing: true });
  });

  it('closes saying the posting is on its way when the funnel does not show it yet', async () => {
    register.mockResolvedValue({ kind: 'pending' });

    const { registered } = await fillAndSubmit();

    expect(registered).toHaveBeenCalledWith({ id: null, existing: false });
  });

  it("shows the API's field errors next to their fields", async () => {
    register.mockResolvedValue({ kind: 'invalid', errors: { url: ['Link inválido.'] } });

    const { root, registered } = await fillAndSubmit();

    expect(root.querySelector('#url-error')!.textContent).toContain('Link inválido.');
    expect(root.querySelector('[name=url]')!.getAttribute('aria-invalid')).toBe('true');
    expect(registered).not.toHaveBeenCalled();
  });

  it('asks for the required fields before calling the API', async () => {
    const fixture = TestBed.createComponent(NewPostingDialog);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;

    root.querySelector('form')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    expect(register).not.toHaveBeenCalled();
    expect(root.querySelector('#title-error')).not.toBeNull();
    expect(root.querySelector('#workMode-error')).not.toBeNull();
  });
});
