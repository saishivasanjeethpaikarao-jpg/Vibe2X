import { describe, expect, it } from 'vitest';
import { buildLabel, describeCurrentBuild, phaseAfterCheck, updateView, UpdatePhase } from '../updateState';

const base = { version: '0.2.0', currentVersion: '0.1.0', currentBuild: 26, targetBuild: 27 };

describe('updateView', () => {
  it('offers no install action once the update is installed', () => {
    const view = updateView({ ...base, phase: 'done' });
    expect(view.actions.map((a) => a.id)).toEqual(['close']);
    expect(view.eyebrow).toBe('COMPLETED');
  });

  it('offers no install action when the app is already up to date', () => {
    const view = updateView({ ...base, phase: 'up-to-date' });
    expect(view.actions.map((a) => a.id)).toEqual(['close']);
    expect(view.body).toContain('Build 26');
  });

  it('offers no action at all while a check, download or install is running', () => {
    for (const phase of ['checking', 'downloading', 'installing'] as UpdatePhase[]) {
      const view = updateView({ ...base, phase });
      expect(view.actions).toEqual([]);
      expect(view.busy).toBe(true);
    }
  });

  it('offers install, not now and skip only when a build is actually available', () => {
    const view = updateView({ ...base, phase: 'update-available' });
    expect(view.actions.map((a) => a.id)).toEqual(['install', 'dismiss', 'skip']);
    expect(view.showNotes).toBe(true);
  });

  it('offers the installer and a way out once the build is downloaded', () => {
    const view = updateView({ ...base, phase: 'ready-to-install' });
    expect(view.actions.map((a) => a.id)).toEqual(['install', 'close']);
  });

  it('offers a retry after a failure and carries the reason', () => {
    const view = updateView({ ...base, phase: 'failed', reason: 'Could not reach the update address.' });
    expect(view.actions.map((a) => a.id)).toEqual(['retry', 'close']);
    expect(view.body).toBe('Could not reach the update address.');
  });

  it('carries download progress only while downloading', () => {
    expect(updateView({ ...base, phase: 'downloading', progress: 0.42 }).progress).toBe(0.42);
    expect(updateView({ ...base, phase: 'update-available', progress: 0.42 }).progress).toBeNull();
  });
});

describe('naming the running build', () => {
  it('names the build number, not just the shared version name', () => {
    expect(describeCurrentBuild({ version: '0.1.0', buildNumber: 26 })).toBe('build 26 (version 0.1.0)');
    expect(buildLabel(26)).toBe('build 26');
  });

  it('says the build number is unavailable instead of hiding it behind the version', () => {
    expect(describeCurrentBuild({ version: '0.1.0' })).toBe('version 0.1.0, build number unavailable');
    expect(buildLabel(undefined)).toBe('build number unavailable');
  });

  it('says so in the sheet body too', () => {
    expect(updateView({ ...base, currentBuild: undefined, phase: 'up-to-date' }).body).toContain('Build number unavailable');
  });
});

describe('phaseAfterCheck', () => {
  it('maps each check result to exactly one phase', () => {
    expect(phaseAfterCheck({ status: 'available' })).toBe('update-available');
    expect(phaseAfterCheck({ status: 'current' })).toBe('up-to-date');
    expect(phaseAfterCheck({ status: 'invalid', reason: 'x' })).toBe('failed');
    expect(phaseAfterCheck({ status: 'disabled' })).toBe('up-to-date');
  });
});
