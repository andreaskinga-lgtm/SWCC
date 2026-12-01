import { SOURCE_SET_ID } from '../../src/shared/application.js';
import type { AppState, DesktopOperations, Result, YearPackage } from '../../src/shared/application.js';
import { reviewReadiness } from '../../src/shared/review.js';
import type { ReviewProgress, ReviewState } from '../../src/shared/review.js';
import { evaluateWorkflow } from '../../src/shared/workflow.js';

declare global {
  interface Window {
    rendererPlatform: NodeJS.Platform;
    rendererFixture: { failGoalWrites: boolean; unexpectedCalls: string[] };
  }
}

interface FixtureState {
  records: YearPackage[];
  selectedId: string | null;
  acknowledgedAt: string | null;
  reviewProgress?: Record<string, ReviewProgress>;
}

// Only renderer interactions are simulated here. Persistence, IPC and native behavior stay in desktop tests.
export function rendererOperations(): DesktopOperations {
  const saved = sessionStorage.getItem('renderer-records');
  const data: FixtureState = saved ? JSON.parse(saved) : { records: [], selectedId: null, acknowledgedAt: null };
  const reviews = new Map<string, ReviewState>();
  const now = '2026-01-15T12:00:00.000Z';
  const ok = <T>(value: T): Result<T> => ({ ok: true, value: structuredClone(value) });
  window.rendererFixture = { failGoalWrites: false, unexpectedCalls: [] };
  function unexpected(name: keyof DesktopOperations) {
    return async (): Promise<never> => {
      window.rendererFixture.unexpectedCalls.push(name);
      throw new Error(`Configure the renderer fixture before calling ${name}.`);
    };
  }
  function record(id: string) {
    const pkg = data.records.find(pkg => pkg.id === id);
    if (!pkg) throw new Error(`Unknown renderer fixture year: ${id}`);
    return pkg;
  }
  function persist() { sessionStorage.setItem('renderer-records', JSON.stringify(data)); }
  function changed(pkg: YearPackage) {
    pkg.contentRevision++;
    persist();
    return ok(pkg);
  }
  function state(): AppState {
    return {
      years: data.records.map(pkg => ({
        id: pkg.id, year: pkg.year, contentRevision: pkg.contentRevision,
        status: evaluateWorkflow(pkg, data.reviewProgress?.[pkg.id] ?? { visitedPages: [], resourcesLaunchedAt: null }).status,
      })),
      selectedPackage: data.records.find(pkg => pkg.id === data.selectedId) ?? null,
      acknowledgedAt: data.acknowledgedAt, schemaVersion: 1,
      dataRevision: data.records.reduce((sum, pkg) => sum + pkg.contentRevision, 0),
      storageDirectory: 'Renderer fixture only', lastBackupAt: null, lastBackupRevision: null,
    };
  }
  function review(id: string): ReviewState {
    record(id);
    const existing = reviews.get(id);
    if (existing) return existing;
    const progress = data.reviewProgress?.[id] ?? { visitedPages: [], resourcesLaunchedAt: null };
    const initial: ReviewState = {
      ...progress, packageId: id, documentId: 'ethics-2018', page: 1, offset: 0, zoom: 100, zoomMode: 'auto',
      reviewRevision: 0, resourcesAvailable: false, readiness: reviewReadiness(progress),
    };
    reviews.set(id, initial);
    return initial;
  }
  function saveReview(current: ReviewState) {
    current.readiness = reviewReadiness(current);
    current.reviewRevision++;
    data.reviewProgress ??= {};
    data.reviewProgress[current.packageId] = {
      visitedPages: current.visitedPages, resourcesLaunchedAt: current.resourcesLaunchedAt,
    };
    persist();
    return ok(current);
  }
  return {
    getOutputFolder: unexpected('getOutputFolder'),
    chooseOutputFolder: unexpected('chooseOutputFolder'),
    clearOutputFolder: unexpected('clearOutputFolder'),
    getState: async () => ok(state()),
    acknowledgeStorage: async () => { data.acknowledgedAt = now; persist(); return ok(state()); },
    createYear: async year => {
      const existing = data.records.find(pkg => pkg.year === year);
      if (existing) throw new Error(`Renderer fixture year ${year} already exists.`);
      const pkg: YearPackage = {
        id: `year-${year}`, year, sourceSetId: SOURCE_SET_ID,
        contentRevision: 0, assessmentRevision: 0, planRevision: 0, reviewRevision: 0,
        assessmentDate: '', planDate: '', strengths: '', peerFeedback: '', learningNeeds: '', annualStandards: [],
        stepCompletions: {
          review: { completedRevision: null, completedAt: null },
          assessment: { completedRevision: null, completedAt: null },
          plan: { completedRevision: null, completedAt: null },
        },
        declarationDate: null, declarationRecordedAt: null, createdAt: now, updatedAt: now, goals: [], activities: [],
      };
      data.records.unshift(pkg);
      data.selectedId = pkg.id;
      persist();
      return ok(pkg);
    },
    openYear: async id => { const pkg = record(id); data.selectedId = id; persist(); return ok(pkg); },
    saveDraft: async input => {
      const pkg = record(input.packageId);
      Object.assign(pkg, input.draft);
      pkg.assessmentRevision++;
      pkg.planRevision++;
      return changed(pkg);
    },
    createGoal: async input => {
      if (window.rendererFixture.failGoalWrites)
        return { ok: false, error: { code: 'STORAGE', message: 'disk full' } };
      const pkg = record(input.packageId);
      const ref = `G${pkg.goals.length + 1}`;
      pkg.goals.push({
        id: `${pkg.id}-${ref}`, packageId: pkg.id, ref, title: input.title, description: input.description ?? '',
        createdAt: now, updatedAt: now,
      });
      pkg.assessmentRevision++;
      pkg.planRevision++;
      return changed(pkg);
    },
    createActivity: async input => {
      const pkg = record(input.packageId);
      const ref = `A${pkg.activities.length + 1}`;
      pkg.activities.push({
        id: `${pkg.id}-${ref}`, packageId: pkg.id, ref, title: input.title, goalIds: input.goalIds ?? [],
        evidenceDescription: input.evidenceDescription ?? '',
        applicationToPractice: input.applicationToPractice ?? '', createdAt: now, updatedAt: now,
      });
      pkg.planRevision++;
      return changed(pkg);
    },
    updateActivity: async ({ packageId, activityId, title, applicationToPractice, evidenceDescription, goalIds }) => {
      const pkg = record(packageId);
      const activity = pkg.activities.find(activity => activity.id === activityId);
      if (!activity) throw new Error(`Unknown renderer fixture activity: ${activityId}`);
      Object.assign(activity, Object.fromEntries(Object.entries({ title, applicationToPractice, evidenceDescription, goalIds })
        .filter(([, value]) => value !== undefined)));
      pkg.planRevision++;
      return changed(pkg);
    },
    getEvidence: async () => ok([]),
    getReview: async id => ok(review(id)),
    recordReviewVisits: async ({ packageId, pages }) => {
      const current = review(packageId);
      current.visitedPages = [...new Set([...current.visitedPages, ...pages])];
      return saveReview(current);
    },
    launchReviewResources: async id => {
      const current = review(id);
      current.resourcesLaunchedAt = now;
      return saveReview(current);
    },
    saveReviewPosition: async position => {
      const current = review(position.packageId);
      Object.assign(current, position);
      return ok(current);
    },
    getReviewDocument: async () => {
      const response = await fetch('/resources/sources/Code-of-Ethics-and-Standards-of-Practice-September-7-2018.pdf');
      if (!response.ok) throw new Error(`Cannot load the renderer fixture PDF: ${response.status}`);
      return ok(new Uint8Array(await response.arrayBuffer()));
    },
    getReaderActive: async () => ok(false),
    getUpdateState: async () => ok({
      currentVersion: '0.4.1', automaticUpdatesEnabled: false, status: 'unavailable', message: 'Renderer fixture',
    }),
    onReaderActiveChanged: () => () => {},
    onUpdateStateChanged: () => () => {},
    onCloseRequested: () => () => {},
    updateGoal: unexpected('updateGoal'), deleteGoal: unexpected('deleteGoal'),
    deleteActivity: unexpected('deleteActivity'),
    deleteYear: unexpected('deleteYear'), getWorkflow: unexpected('getWorkflow'),
    getPlanReadiness: unexpected('getPlanReadiness'),
    recordDeclaration: unexpected('recordDeclaration'),
    resetReviewSection: unexpected('resetReviewSection'), resetReviewResources: unexpected('resetReviewResources'),
    importEvidence: unexpected('importEvidence'), replaceEvidence: unexpected('replaceEvidence'),
    removeEvidence: unexpected('removeEvidence'), previewEvidence: unexpected('previewEvidence'),
    openEvidence: unexpected('openEvidence'), createFullBackup: unexpected('createFullBackup'),
    getBackupProgress: unexpected('getBackupProgress'), cancelFullBackup: unexpected('cancelFullBackup'),
    exportForms: unexpected('exportForms'), exportPortfolio: unexpected('exportPortfolio'),
    getPortfolioProgress: unexpected('getPortfolioProgress'), cancelPortfolioExport: unexpected('cancelPortfolioExport'),
    inspectFullBackup: unexpected('inspectFullBackup'), getRestoreProgress: unexpected('getRestoreProgress'),
    cancelRestorePreview: unexpected('cancelRestorePreview'), replaceFullDataset: unexpected('replaceFullDataset'),
    setAutomaticUpdates: unexpected('setAutomaticUpdates'), checkForUpdates: unexpected('checkForUpdates'),
    downloadUpdate: unexpected('downloadUpdate'), cancelUpdateDownload: unexpected('cancelUpdateDownload'),
    dismissUpdateNotice: unexpected('dismissUpdateNotice'), restartToUpdate: unexpected('restartToUpdate'),
    openUpdateInstaller: unexpected('openUpdateInstaller'), completeClose: unexpected('completeClose'),
  };
}
