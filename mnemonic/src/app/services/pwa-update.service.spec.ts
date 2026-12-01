import {provideZonelessChangeDetection} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {SwUpdate, UnrecoverableStateEvent, VersionEvent} from '@angular/service-worker';
import {Subject} from 'rxjs';
import {
  PWA_RELOAD_PAGE,
  PWA_UPDATE_CHECK_INTERVAL_MS,
  PwaUpdateService,
} from './pwa-update.service';

interface MockSwUpdate {
  isEnabled: boolean;
  versionUpdates$: Subject<VersionEvent>;
  unrecoverable$: Subject<UnrecoverableStateEvent>;
  versionUpdates: ReturnType<Subject<VersionEvent>['asObservable']>;
  unrecoverable: ReturnType<Subject<UnrecoverableStateEvent>['asObservable']>;
  checkForUpdate: jasmine.Spy<() => Promise<boolean>>;
  activateUpdate: jasmine.Spy<() => Promise<boolean>>;
}

function createMockSwUpdate(isEnabled = true): MockSwUpdate {
  const versionUpdates$ = new Subject<VersionEvent>();
  const unrecoverable$ = new Subject<UnrecoverableStateEvent>();
  return {
    isEnabled,
    versionUpdates$,
    unrecoverable$,
    versionUpdates: versionUpdates$.asObservable(),
    unrecoverable: unrecoverable$.asObservable(),
    checkForUpdate: jasmine.createSpy('checkForUpdate').and.resolveTo(true),
    activateUpdate: jasmine.createSpy('activateUpdate').and.resolveTo(true),
  };
}

describe('PwaUpdateService', () => {
  afterEach(() => {
    jasmine.clock().uninstall();
  });

  it('acts as a safe no-op when SwUpdate is omitted', async () => {
    const reloadSpy = jasmine.createSpy('reload');
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        {provide: PWA_RELOAD_PAGE, useValue: reloadSpy},
      ],
    });

    const service = TestBed.inject(PwaUpdateService);
    expect(service.updateKind()).toBe('none');
    expect(service.hasPendingUpdate()).toBe(false);
    expect(await service.checkForUpdate()).toBe(false);

    await service.applyUpdate();
    expect(reloadSpy).toHaveBeenCalledTimes(1);
  });

  it('acts as a safe no-op when SwUpdate is disabled', async () => {
    const mockSw = createMockSwUpdate(false);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        {provide: SwUpdate, useValue: mockSw},
      ],
    });

    const service = TestBed.inject(PwaUpdateService);
    mockSw.versionUpdates$.next({
      type: 'VERSION_READY',
      currentVersion: {hash: 'v1'},
      latestVersion: {hash: 'v2'},
    });

    expect(service.updateKind()).toBe('none');
    expect(service.hasPendingUpdate()).toBe(false);
    expect(await service.checkForUpdate()).toBe(false);
    expect(mockSw.checkForUpdate).not.toHaveBeenCalled();
  });

  it('sets ready state only on VERSION_READY and ignores VERSION_DETECTED', () => {
    const mockSw = createMockSwUpdate(true);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        {provide: SwUpdate, useValue: mockSw},
      ],
    });

    const service = TestBed.inject(PwaUpdateService);
    mockSw.versionUpdates$.next({
      type: 'VERSION_DETECTED',
      version: {hash: 'v2'},
    });
    expect(service.updateKind()).toBe('none');
    expect(service.hasPendingUpdate()).toBe(false);

    mockSw.versionUpdates$.next({
      type: 'VERSION_READY',
      currentVersion: {hash: 'v1'},
      latestVersion: {hash: 'v2'},
    });
    expect(service.updateKind()).toBe('ready');
    expect(service.dismissed()).toBe(false);
    expect(service.hasPendingUpdate()).toBe(true);
  });

  it('dismisses for the session and resurfaces on a subsequent VERSION_READY or unrecoverable event', () => {
    const mockSw = createMockSwUpdate(true);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        {provide: SwUpdate, useValue: mockSw},
      ],
    });

    const service = TestBed.inject(PwaUpdateService);
    mockSw.versionUpdates$.next({
      type: 'VERSION_READY',
      currentVersion: {hash: 'v1'},
      latestVersion: {hash: 'v2'},
    });
    expect(service.hasPendingUpdate()).toBe(true);

    service.dismiss();
    expect(service.dismissed()).toBe(true);
    expect(service.hasPendingUpdate()).toBe(false);

    mockSw.unrecoverable$.next({
      type: 'UNRECOVERABLE_STATE',
      reason: 'Missing hash',
    });
    expect(service.updateKind()).toBe('unrecoverable');
    expect(service.dismissed()).toBe(false);
    expect(service.hasPendingUpdate()).toBe(true);
  });

  it('activates updates on ready and skips activateUpdate on unrecoverable before reloading', async () => {
    const mockSw = createMockSwUpdate(true);
    const reloadSpy = jasmine.createSpy('reload');
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        {provide: SwUpdate, useValue: mockSw},
        {provide: PWA_RELOAD_PAGE, useValue: reloadSpy},
      ],
    });

    const service = TestBed.inject(PwaUpdateService);
    mockSw.versionUpdates$.next({
      type: 'VERSION_READY',
      currentVersion: {hash: 'v1'},
      latestVersion: {hash: 'v2'},
    });
    await service.applyUpdate();
    expect(mockSw.activateUpdate).toHaveBeenCalledTimes(1);
    expect(reloadSpy).toHaveBeenCalledTimes(1);

    mockSw.activateUpdate.calls.reset();
    reloadSpy.calls.reset();
    mockSw.unrecoverable$.next({
      type: 'UNRECOVERABLE_STATE',
      reason: 'Missing chunk',
    });
    await service.applyUpdate();
    expect(mockSw.activateUpdate).not.toHaveBeenCalled();
    expect(reloadSpy).toHaveBeenCalledTimes(1);
  });

  it('reloads even when activateUpdate rejects and ignores concurrent applyUpdate clicks', async () => {
    const mockSw = createMockSwUpdate(true);
    let resolveActivate!: (value: boolean) => void;
    mockSw.activateUpdate.and.returnValue(
      new Promise<boolean>((resolve) => {
        resolveActivate = resolve;
      })
    );
    const reloadSpy = jasmine.createSpy('reload');
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        {provide: SwUpdate, useValue: mockSw},
        {provide: PWA_RELOAD_PAGE, useValue: reloadSpy},
      ],
    });

    const service = TestBed.inject(PwaUpdateService);
    mockSw.versionUpdates$.next({
      type: 'VERSION_READY',
      currentVersion: {hash: 'v1'},
      latestVersion: {hash: 'v2'},
    });

    const firstCall = service.applyUpdate();
    const secondCall = service.applyUpdate();
    expect(mockSw.activateUpdate).toHaveBeenCalledTimes(1);
    resolveActivate(true);
    await Promise.all([firstCall, secondCall]);
    expect(reloadSpy).toHaveBeenCalledTimes(1);

    mockSw.activateUpdate.and.rejectWith(new Error('activation failed'));
    reloadSpy.calls.reset();
    await service.applyUpdate();
    expect(reloadSpy).toHaveBeenCalledTimes(1);
  });

  it('skips checkForUpdate while offline and catches checkForUpdate errors', async () => {
    const mockSw = createMockSwUpdate(true);
    const onLineProto = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine');
    let online = false;
    Object.defineProperty(Navigator.prototype, 'onLine', {
      configurable: true,
      get: () => online,
    });

    try {
      TestBed.configureTestingModule({
        providers: [
          provideZonelessChangeDetection(),
          {provide: SwUpdate, useValue: mockSw},
        ],
      });

      const service = TestBed.inject(PwaUpdateService);
      expect(await service.checkForUpdate()).toBe(false);
      expect(mockSw.checkForUpdate).not.toHaveBeenCalled();

      online = true;
      mockSw.checkForUpdate.and.rejectWith(new Error('network error'));
      expect(await service.checkForUpdate()).toBe(false);
      expect(mockSw.checkForUpdate).toHaveBeenCalledTimes(1);
    } finally {
      if (onLineProto) {
        Object.defineProperty(Navigator.prototype, 'onLine', onLineProto);
      }
    }
  });

  it('checks for updates on visibilitychange only when visible and after the 1-hour interval', () => {
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date(1_700_000_000_000));

    const mockSw = createMockSwUpdate(true);
    const prevDescriptor = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    let visibility: DocumentVisibilityState = 'hidden';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    });

    try {
      TestBed.configureTestingModule({
        providers: [
          provideZonelessChangeDetection(),
          {provide: SwUpdate, useValue: mockSw},
        ],
      });

      TestBed.inject(PwaUpdateService);

      jasmine.clock().tick(PWA_UPDATE_CHECK_INTERVAL_MS);
      document.dispatchEvent(new Event('visibilitychange'));
      expect(mockSw.checkForUpdate).not.toHaveBeenCalled();

      visibility = 'visible';
      jasmine.clock().mockDate(new Date(1_700_000_000_000));
      jasmine.clock().tick(PWA_UPDATE_CHECK_INTERVAL_MS - 1_000);
      document.dispatchEvent(new Event('visibilitychange'));
      expect(mockSw.checkForUpdate).not.toHaveBeenCalled();

      jasmine.clock().tick(1_000);
      document.dispatchEvent(new Event('visibilitychange'));
      expect(mockSw.checkForUpdate).toHaveBeenCalledTimes(1);

      TestBed.resetTestingModule();
      jasmine.clock().tick(PWA_UPDATE_CHECK_INTERVAL_MS + 1_000);
      document.dispatchEvent(new Event('visibilitychange'));
      expect(mockSw.checkForUpdate).toHaveBeenCalledTimes(1);
    } finally {
      if (prevDescriptor) {
        Object.defineProperty(document, 'visibilityState', prevDescriptor);
      } else {
        delete (document as unknown as Record<string, unknown>)['visibilityState'];
      }
    }
  });
});
