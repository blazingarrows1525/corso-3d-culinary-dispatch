export type UserRole =
  | "customer"
  | "courier"
  | "merchant"
  | "support_agent"
  | "admin";

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  phone: string;
  role: UserRole;
  avatarColor: string;
  defaultAddress: string;
  defaultLat: number;
  defaultLng: number;
  isSandbox?: boolean;
  sandboxId?: string | null;
  createdAt: string;
}

export type Model3DType =
  | "ramen"
  | "pizza"
  | "burger"
  | "sushi"
  | "dessert"
  | "beverage"
  | "bowl";

export interface DishModifierOption {
  id: string;
  name: string;
  priceCents: number;
}

export interface Dish3DConfig {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  garnishColor: string;
  steamIntensity: number; // 0 to 1
  explodedLayers: string[];
}

export interface Restaurant {
  id: string;
  slug: string;
  name: string;
  cuisine: string;
  tagline: string;
  description: string;
  rating: number;
  reviewCount: number;
  etaMin: number;
  etaMax: number;
  deliveryFeeCents: number;
  minOrderCents: number;
  kitchenLat: number;
  kitchenLng: number;
  district: string;
  accentColor: string;
  thermalBadge: string;
  isOpen: boolean;
}

export interface MenuItem {
  id: string;
  restaurantId: string;
  restaurantName?: string;
  restaurantSlug?: string;
  name: string;
  slug: string;
  category: string;
  description: string;
  priceCents: number;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  prepMinutes: number;
  targetTempC: number;
  dietaryTags: string[];
  allergens: string[];
  model3dType: Model3DType;
  model3dConfig: Dish3DConfig;
  modifiers: DishModifierOption[];
  isFeatured: boolean;
  isAvailable: boolean;
}

export type OrderStatus =
  | "PLACED"
  | "CONFIRMED"
  | "PREPARING"
  | "QUALITY_SEALED"
  | "PICKED_UP"
  | "IN_TRANSIT"
  | "ARRIVING"
  | "DELIVERED"
  | "CANCELLED";

export type DropZoneType = "porch" | "lobby" | "hand_off" | "smart_locker";

export interface OrderItemRecord {
  id: string;
  orderId: string;
  menuItemId: string;
  name: string;
  model3dType: Model3DType;
  quantity: number;
  unitPriceCents: number;
  modifiers: DishModifierOption[];
  specialNotes: string | null;
}

export interface OrderEvidenceEvent {
  id: string;
  orderId: string;
  seq: number;
  stage: OrderStatus;
  title: string;
  detail: string;
  actorRole: string;
  actorName: string;
  tempC: number;
  tiltDeg: number;
  sealStatus: string;
  evidenceType:
    | "prep_3d"
    | "thermal_seal_3d"
    | "route_3d"
    | "lidar_pod_3d"
    | "otp_handshake";
  metadata: Record<string, unknown>;
  prevHash: string;
  eventHash: string;
  createdAt: string;
}

export interface OrderTelemetryPoint {
  id: string;
  orderId: string;
  seq: number;
  progressPct: number;
  lat: number;
  lng: number;
  altitudeM: number;
  speedKmh: number;
  tempC: number;
  humidityPct: number;
  tiltDeg: number;
  gForce: number;
  recordedAt: string;
}

export interface PodSummary {
  dropZoneType: DropZoneType;
  parcelDimensionsCm: [number, number, number];
  placementOffsetMeters: [number, number];
  lidarConfidencePct: number;
  courierNote: string;
  snapshotCode: string;
  capturedAt: string;
}

export interface OrderRecord {
  id: string;
  customerId: string;
  customerName?: string;
  restaurantId: string;
  restaurantName: string;
  restaurantSlug: string;
  restaurantDistrict: string;
  kitchenLat: number;
  kitchenLng: number;
  courierId: string | null;
  courierName: string | null;
  status: OrderStatus;
  subtotalCents: number;
  deliveryFeeCents: number;
  thermalVaultFeeCents: number;
  taxCents: number;
  tipCents: number;
  discountCents: number;
  totalCents: number;
  promoCode: string | null;
  paymentMethod: string;
  paymentLast4: string | null;
  paymentStatus: string;
  deliveryAddress: string;
  deliveryInstructions: string | null;
  dropZoneType: DropZoneType;
  deliveryLat: number;
  deliveryLng: number;
  deliveryOtp?: string; // Only returned to customer owner or admin
  otpVerified: boolean;
  otpAttempts?: number;
  otpLocked?: boolean;
  isSandbox?: boolean;
  sandboxId?: string | null;
  sealCode: string;
  sealIntact: boolean;
  targetTempC: number;
  currentTempC: number;
  progressPct: number;
  estimatedMinutesLeft: number;
  podSummary: PodSummary | null;
  rating: number | null;
  reviewComment: string | null;
  createdAt: string;
  updatedAt: string;
  deliveredAt: string | null;
  items: OrderItemRecord[];
  evidenceEvents: OrderEvidenceEvent[];
  telemetryPoints: OrderTelemetryPoint[];
  chainVerified?: boolean;
}

export type ChatChannel = "ai" | "human";
export type ChatThreadStatus =
  | "active"
  | "queued_human"
  | "assigned_human"
  | "resolved";

export interface ChatAttachment {
  type:
    | "dish_card"
    | "order_card"
    | "evidence_snapshot"
    | "promo_card"
    | "handoff_action";
  title: string;
  subtitle?: string;
  data: Record<string, unknown>;
}

export interface ChatMessageRecord {
  id: string;
  threadId: string;
  senderType: "customer" | "ai" | "human_agent" | "system";
  senderId: string | null;
  senderName: string;
  content: string;
  attachments: ChatAttachment[];
  isInternalNote: boolean;
  createdAt: string;
}

export interface ChatThreadRecord {
  id: string;
  customerId: string;
  customerName?: string;
  customerEmail?: string;
  orderId: string | null;
  channel: ChatChannel;
  status: ChatThreadStatus;
  priority: "normal" | "high" | "urgent";
  assignedAgentId: string | null;
  assignedAgentName?: string | null;
  subject: string;
  handoffSummary: string | null;
  createdAt: string;
  updatedAt: string;
  messages?: ChatMessageRecord[];
}

export interface AuditLogRecord {
  id: string;
  userId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  ipAddress: string | null;
  status: string;
  detail: string | null;
  createdAt: string;
}

export interface CartItem {
  cartKey: string;
  menuItem: MenuItem;
  quantity: number;
  modifiers: DishModifierOption[];
  specialNotes: string;
}
