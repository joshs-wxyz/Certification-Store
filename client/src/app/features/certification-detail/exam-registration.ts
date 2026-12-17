import type { Certification } from '../../core/models/certification';

const issuers = [
  {
    vendors: ['aws', 'amazon web services'],
    portal: 'https://aws.amazon.com/certification/certification-prep/testing/',
    exams: [{
      titles: ['aws certified solutions architect associate'],
      url: 'https://aws.amazon.com/certification/certified-solutions-architect-associate/',
    }],
  },
  {
    vendors: ['microsoft', 'microsoft azure'],
    portal: 'https://learn.microsoft.com/en-us/credentials/certifications/register-schedule-exam',
    exams: [{
      titles: ['microsoft certified azure fundamentals', 'azure fundamentals', 'az 900'],
      url: 'https://learn.microsoft.com/en-us/credentials/certifications/azure-fundamentals/',
    }],
  },
  {
    vendors: ['google cloud', 'gcp'],
    portal: 'https://cloud.google.com/learn/certification',
    exams: [{
      titles: ['google cloud certified professional cloud architect', 'google cloud professional cloud architect', 'professional cloud architect'],
      url: 'https://cloud.google.com/learn/certification/cloud-architect',
    }],
  },
] as const;

export function examRegistration(certification: Certification): { url: string; label: string } | undefined {
  if (certification.unverified) return undefined;

  const vendor = normalize(certification.vendor);
  const issuer = issuers.find(({ vendors }) => vendors.some((name) => name === vendor));
  if (!issuer) return undefined;

  const title = normalize(certification.title);
  const exam = issuer.exams.find(({ titles }) => titles.some((name) => name === title));
  return exam
    ? { url: exam.url, label: 'View exam and registration' }
    : { url: issuer.portal, label: "Find your exam on the issuer's site" };
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
