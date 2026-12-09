import type { CatalogStore } from './certification.service.js';
import type { Certification } from './schema.js';

/**
 * Well-known certifications put into an empty shared catalog on a fresh local (dev) start, so the
 * app has something to browse and track. They have no creator (`created_by` is null) but, like any
 * entry, any signed-in user can delete them. A fully emptied catalog is seeded again on the next dev start.
 * Hand-written: no prices, exam codes, pass marks or URLs, which go out of date.
 */
export const SEED_CERTIFICATIONS: readonly Certification[] = [
  {
    id: 'seed-aws-solutions-architect-associate',
    title: 'AWS Certified Solutions Architect – Associate',
    vendor: 'Amazon Web Services',
    level: 'Associate',
    shortDescription: 'Design secure, resilient, high-performing and cost-optimised architectures on AWS.',
    description:
      'Validates the ability to design solutions on Amazon Web Services that follow the AWS Well-Architected Framework.\n\n' +
      'Covers designing secure access to AWS resources, resilient and highly available architectures, ' +
      'high-performing compute, storage, database and networking solutions, and cost-optimised designs.',
    intendedFor: ['Solutions architects', 'Cloud engineers', 'Developers designing systems on AWS'],
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'seed-microsoft-azure-fundamentals',
    title: 'Microsoft Certified: Azure Fundamentals',
    vendor: 'Microsoft',
    level: 'Foundational',
    shortDescription: 'Foundational knowledge of cloud concepts and core Microsoft Azure services.',
    description:
      'An entry-level certification that shows an understanding of cloud concepts and how they are applied in Microsoft Azure.\n\n' +
      'Covers cloud models and service types, core Azure architecture and services such as compute, networking and storage, ' +
      'and Azure management and governance, including cost management, security and compliance tools.',
    intendedFor: ['People new to the cloud', 'Business and sales roles working with Azure', 'Developers starting with Azure'],
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'seed-google-cloud-professional-cloud-architect',
    title: 'Google Cloud Certified – Professional Cloud Architect',
    vendor: 'Google Cloud',
    level: 'Professional',
    shortDescription: 'Design, plan and manage robust, secure and scalable solutions on Google Cloud.',
    description:
      'Validates the ability to design and manage cloud solution architectures on Google Cloud that meet business and technical requirements.\n\n' +
      'Covers designing and planning a cloud architecture, provisioning and managing infrastructure, designing for security ' +
      'and compliance, analysing and optimising processes, and keeping solutions reliable in operation.',
    intendedFor: ['Cloud architects', 'Senior cloud engineers', 'Technical leads planning Google Cloud migrations'],
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

/** Adds the seed entries when the catalog is empty. Returns how many were added. */
export function seedCatalog(catalog: CatalogStore, entries: readonly Certification[] = SEED_CERTIFICATIONS): number {
  if (catalog.listCatalog().length > 0) return 0;
  for (const entry of entries) catalog.addToCatalog(null, entry);
  return entries.length;
}
