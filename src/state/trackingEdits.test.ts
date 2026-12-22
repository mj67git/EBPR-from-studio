import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import type { BprProduct } from '../types/bpr';
import { TrackingEdit } from './trackingEdits';

const base = { id: 'batch', rowVersion: 1, status: 'IN_PROGRESS', deviationDescription: 'اول' } as BprProduct;
const conflict = new ApiError('conflict', 409, 'CONFLICT');
const setup = (latest: BprProduct) => {
  const save = vi.fn().mockRejectedValueOnce(conflict).mockResolvedValue({ ...latest, rowVersion: 3 });
  const complete = vi.fn();
  return { save, complete, edit: new TrackingEdit(base, save, async () => latest, () => {}, complete, 700) };
};

describe('tracking autosave', () => {
  it('rebases disjoint edits onto the latest version', async () => {
    const { edit, save } = setup({ ...base, rowVersion: 2, expiryDateFa: '1408/01/01' });
    edit.edit({ deviationDescription: 'محلی' });
    await edit.flush();
    expect(save.mock.calls).toEqual([[{ deviationDescription: 'محلی' }, 1], [{ deviationDescription: 'محلی' }, 2]]);
  });

  it.each([true, false])('preserves conflicting input until the user chooses (mine=%s)', async mine => {
    const { edit, save, complete } = setup({ ...base, rowVersion: 2, deviationDescription: 'سامانه' });
    edit.edit({ deviationDescription: 'محلی' });
    await edit.flush();
    expect(edit.conflicts).toEqual(['deviationDescription']);
    expect(edit.preview.deviationDescription).toBe('محلی');
    expect(complete).not.toHaveBeenCalled();
    edit.resolve('deviationDescription', mine);
    await edit.flush();
    expect(save).toHaveBeenCalledTimes(mine ? 2 : 1);
    expect(complete).toHaveBeenCalledOnce();
  });

  it('recognizes a committed write when its response was lost', async () => {
    const { edit, save, complete } = setup({ ...base, rowVersion: 2, deviationDescription: 'مشترک' });
    edit.edit({ deviationDescription: 'مشترک' });
    await edit.flush();
    expect(save).toHaveBeenCalledOnce();
    expect(complete).toHaveBeenCalledOnce();
  });

  it('keeps newer typing through a late response and a network failure', async () => {
    const { edit, save, complete } = setup(base);
    let ack!: (value: BprProduct) => void;
    save.mockReset().mockImplementationOnce(() => new Promise(resolve => { ack = resolve; }))
      .mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ ...base, rowVersion: 3, deviationDescription: 'دوم' });
    edit.edit({ deviationDescription: 'یک' });
    const saving = edit.flush();
    edit.edit({ deviationDescription: 'دوم' });
    ack({ ...base, rowVersion: 2, deviationDescription: 'یک' });
    await saving;
    expect(edit.preview.deviationDescription).toBe('دوم');
    expect(edit.error).toBe('offline');
    expect(complete).not.toHaveBeenCalled();
    edit.schedule();
    await edit.flush();
    expect(save).toHaveBeenLastCalledWith({ deviationDescription: 'دوم' }, 2);
    expect(complete).toHaveBeenCalledOnce();
  });
});
