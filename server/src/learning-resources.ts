import type { StudyPlan, StudyPlanRequest, StudyPlanResource } from './schema.js';

type Candidate = { id: string; title: string; url: string };

const vendorSources = [
  [['aws', 'amazon web services'], 'AWS Training and Certification', 'https://aws.amazon.com/training/'],
  [['microsoft', 'azure', 'microsoft azure'], 'Microsoft Learn Training', 'https://learn.microsoft.com/en-us/training/'],
  [['google', 'google cloud', 'gcp'], 'Google Cloud Training', 'https://cloud.google.com/learn/training'],
  [['cncf', 'linux foundation', 'the linux foundation', 'the linux foundation / cncf'], 'Kubernetes Tutorials', 'https://kubernetes.io/docs/tutorials/'],
  [['pmi', 'project management institute'], 'PMI Certification Resources', 'https://www.pmi.org/certifications'],
  [['istqb'], 'ISTQB Certifications and Study Materials', 'https://istqb.org/certifications/'],
] as const;

export function learningCandidates(request: StudyPlanRequest): Candidate[] {
  const vendor = request.certification.vendor?.trim().toLowerCase();
  const source = vendorSources.find(([names]) => names.some((name) => name === vendor));
  const supplied = request.preferences.learningUrl;
  const candidates: Candidate[] = [];
  if (supplied) candidates.push({ id: 'provided-resource', title: 'Learner-provided study resource', url: supplied });
  if (source && source[2] !== supplied) {
    candidates.push({ id: 'vendor-training', title: source[1], url: source[2] });
  }
  return candidates;
}

export function resolveLearningResources(resources: StudyPlan['resources'], candidates: Candidate[]): StudyPlanResource[] {
  const used = new Set<string>();
  const resolved: StudyPlanResource[] = [];
  for (const { resourceId, title, type, note } of resources) {
    const candidate = candidates.find(({ id }) => id === resourceId);
    if (!candidate) {
      resolved.push({ title, type, note });
    } else if (!used.has(candidate.id)) {
      used.add(candidate.id);
      resolved.push({ title: candidate.title, type, note, url: candidate.url });
    }
  }
  const first = candidates[0];
  if (used.size === 0 && first) {
    resolved.unshift({
      title: first.title, type: 'other', url: first.url,
      note: 'Use this resource alongside the topics recommended in your study plan.',
    });
  }
  return resolved;
}
