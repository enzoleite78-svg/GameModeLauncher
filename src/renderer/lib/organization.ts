import { createContext, useContext } from 'react';
import type { Organization } from '../../shared/organization';
import type { Game } from '../../shared/types';

interface OrganizationContext {
  data: Organization;
  visible: Game[];
  /** Os visíveis e, depois deles, os da conta que não estão neste PC. */
  library: Game[];
  hidden: Game[];
  save: (next: Organization) => Promise<boolean>;
}
export const Organizer = createContext<OrganizationContext | null>(null);
export const useOrganization = () => useContext(Organizer)!;
