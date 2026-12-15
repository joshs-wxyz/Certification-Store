import { STUDY_PLANS_STORAGE_KEY, StudyPlanStore } from './study-plan.store';
import { StudyPlanResponse } from '../models/study-plan';

describe('StudyPlanStore', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('returns null when no plan is saved', () => {
    const store = new StudyPlanStore();

    expect(store.load('aws-saa')).toBeNull();
  });

  it('loads a saved plan after a new store instance is created', () => {
    const firstStore = new StudyPlanStore();
    const response = createResponse('saved plan');

    firstStore.save('aws-saa', response);

    const refreshedStore = new StudyPlanStore();

    expect(refreshedStore.load('aws-saa')).toEqual(response);
  });

  it('keeps only the latest plan for the same certification', () => {
    const store = new StudyPlanStore();
    const firstResponse = createResponse('first plan');
    const latestResponse = createResponse('latest plan');

    store.save('aws-saa', firstResponse);
    store.save('aws-saa', latestResponse);

    expect(store.load('aws-saa')).toEqual(latestResponse);
  });

  it('keeps plans for different certifications separate', () => {
    const store = new StudyPlanStore();
    const awsResponse = createResponse('AWS plan');
    const azureResponse = createResponse('Azure plan');

    store.save('aws-saa', awsResponse);
    store.save('azure-admin', azureResponse);

    expect(store.load('aws-saa')).toEqual(awsResponse);
    expect(store.load('azure-admin')).toEqual(azureResponse);
  });

  it('returns null when saved storage has an invalid shape', () => {
    localStorage.setItem(STUDY_PLANS_STORAGE_KEY, JSON.stringify({ 'aws-saa': { invalid: true } }));

    const store = new StudyPlanStore();

    expect(store.load('aws-saa')).toBeNull();
  });
});

/**
 * Creates a minimal valid response for storage behavior tests.
 */
function createResponse(summary: string): StudyPlanResponse {
  return {
    plan: {
      summary,
      totalWeeks: 1,
      hoursPerWeek: 5,
      prerequisites: [],
      weeks: [],
      resources: [],
      examTips: [],
    },
    provider: 'github-copilot',
    model: 'test-model',
    generatedAt: new Date().toISOString(),
  };
}