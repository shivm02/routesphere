export type ShipmentStatus =
  | 'CREATED' | 'SCHEDULED' | 'ASSIGNED' | 'PICKED_UP' | 'IN_TRANSIT'
  | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'DELAYED' | 'EXCEPTION' | 'CANCELLED';

const ALLOWED_TRANSITIONS: Record<ShipmentStatus, ShipmentStatus[]> = {
  CREATED: ['SCHEDULED', 'ASSIGNED', 'CANCELLED'],
  SCHEDULED: ['ASSIGNED', 'CANCELLED'],
  ASSIGNED: ['PICKED_UP', 'IN_TRANSIT', 'DELAYED', 'CANCELLED'],
  PICKED_UP: ['IN_TRANSIT', 'DELAYED', 'EXCEPTION'],
  IN_TRANSIT: ['OUT_FOR_DELIVERY', 'DELAYED', 'EXCEPTION', 'DELIVERED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'DELAYED', 'EXCEPTION'],
  DELAYED: ['IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'EXCEPTION'],
  EXCEPTION: ['ASSIGNED', 'IN_TRANSIT', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: [],
};

export function canTransition(from: ShipmentStatus, to: ShipmentStatus): boolean {
  if (from === to) return false;
  return (ALLOWED_TRANSITIONS[from] || []).includes(to);
}
