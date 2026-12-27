export type Role = 'admin' | 'merchant' | 'customer' | 'field_manager' | 'staff' | 'account_head';
export type Period = 'today' | 'week' | 'month' | 'custom';

export interface UserProfile {
  id: string;
  customer_code?: string;
  email: string;
  full_name: string; // Used by admin/merchant
  name?: string;     // Used by customer
  phone?: string;    // Used by customer
  role: Role;
  merchant_id: string | null;
  reward_points?: number;
  must_change_password?: boolean;
  password_reset_at?: string | null;
  password_changed_at?: string | null;
}

export interface Pagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface User {
  id: string;
  email?: string;
  phone?: string;
  role: Role;
  fullName?: string;
  merchantId?: string;
  name?: string;
  merchantCode?: string;
  mustChangePassword?: boolean;
}

export interface MerchantCategory {
  id: string;
  name: string;
  created_at: string;
}

export interface Merchant {
  opening_time?: string | null;
  closing_time?: string | null;
  id: string;
  merchantCode: string;
  name: string;
  email: string;
  phone: string;
  address?: string;
  latitude?: number;
  longitude?: number;
  category?: string;
  categoryId?: string;
  joined: string;
  orderCount?: number;
  mustChangePassword?: boolean;
  point_balance?: number;
  reward_rate_bps?: number;
  subscription_expires_at?: string;
  subscription_mandate_id?: string;
  hasPushToken?: boolean;
}

export type OfferStatus = 'pending' | 'approved' | 'rejected';
export type CampaignStatus = 'queued' | 'processing' | 'completed' | 'partial_failed' | 'failed';

export interface OfferCampaign {
  id: string;
  status: CampaignStatus;
  totalRecipients: number;
  queued: number;
  processing: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  skipped: number;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  failureCode: string | null;
  failureReason: string | null;
}

export interface Offer {
  audience?: 'all' | 'loyal' | 'purchase_range';
  id: string;
  merchantId: string | null;
  merchant: string;
  merchantCode: string;
  title: string;
  description: string;
  category?: string | null;
  imageUrl: string;
  bannerImageUrl?: string | null;
  offerImageUrl?: string | null;
  expiresAt: string;
  status: OfferStatus;
  rejectionReason: string;
  reviewedAt: string | null;
  broadcastAt: string | null;
  createdAt: string;
  updatedAt: string;
  campaign: OfferCampaign | null;
}

export interface Membership {
  merchantId: string;
  merchant: string;
  rewardPoints: number;
  qrScans: number;
  joinedAt: string;
}

export interface Customer {
  id: string;
  databaseId: string;
  name: string;
  phone: string;
  email: string;
  registrationSource?: 'merchant' | 'self';
  registeredAt: string;
  qrScans: number;
  rewardPoints: number;
  totalRewardPoints?: number;
  merchantId: string;
  merchant: string;
  merchantCount?: number;
  memberships?: Membership[];
  orderCount?: number;
  totalSpend?: number;
  isRetained?: boolean;
}

export interface Order {
  salesAmount?: number;
  merchantDiscount?: number;
  merchantSalesAmount?: number;
  customerPayable?: number;
  campaignDiscount?: number;
  couponDiscount?: number;
  id: string;
  orderNo: string;
  cid: string;
  customer: string;
  phone: string;
  email: string;
  amount: number;
  merchant: string;
  location: string;
  rewardPoints: number;
  rewardPercentage: number;
  earningPointsPer100?: number | null;
  discountType?: 'percentage' | 'flat' | 'none' | null;
  discountPercentage?: number | null;
  discountAmount?: number | null;
  isReturning: boolean;
  source: 'registration' | 'qr';
  timestamp: string;
  whatsappStatus: 'queued' | 'sent' | 'delivered' | 'read' | 'failed' | 'not_sent';
  emailSent: boolean;
}

export interface RewardSettings {
  earnOptions: number[];
  redeemOptions: number[];
  merchantEarnPoints?: number;
  merchantRedeemDiscount?: number;
  merchantDiscountType?: 'percentage' | 'flat';
  merchantCheckoutConfirmationRequired?: boolean;
  merchantFlatDiscount?: number;
  subscription?: { price: number; points: number; days: number; plans?: Array<{ id: string; name: string; monthly: number; yearly: number; points: number; days: number }> };
}

export interface DashboardData {
  summary: {
    totalOrders: number;
    totalRevenue: number;
    rewardPointsIssued: number;
    totalPointsRedeemed?: number;
    totalCustomers: number;
  };
  intervals: Array<{ label: string; orders: number; revenue: number }>;
  retention: {
    lifetimeCustomers: number;
    selectedVisits: number;
    todayVisits: number;
    weekVisits: number;
    monthVisits: number;
  };
}

export interface MerchantSummaryResponse {
  merchant: Merchant;
  summary: {
    totalOrders: number;
    pointsIssued: number;
    totalCustomers: number;
    retainedCustomers: number;
    retentionRate: number;
  };
  customers: Customer[];
}

export interface Administrator {
  id: string;
  fullName: string;
  email: string;
  createdAt: string;
  isCurrent: boolean;
}

export interface Product {
  id: string;
  merchantId: string;
  merchant: string;
  merchantCode: string;
  name: string;
  description: string;
  price: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type CustomerOrderStatus = 'pending' | 'accepted' | 'rejected' | 'completed' | 'cancelled';

export interface CustomerOrderItem {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number | null;
  type: 'catalog' | 'custom';
}

export interface CustomerOrder {
  id: string;
  requestNo: string;
  customerId: string;
  customer: string;
  customerPhone: string;
  merchantId: string;
  merchant: string;
  status: CustomerOrderStatus;
  note: string;
  total: number | null;
  createdAt: string;
  updatedAt: string;
  items: CustomerOrderItem[];
}

export interface MerchantNotification {
  id: string;
  merchantId: string;
  customerOrderId: string;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
  requestNo: string;
  status: CustomerOrderStatus;
}

export type BannerPlacement = 'top' | 'downside' | 'explore';
export type BannerLinkType = 'explore' | 'merchant' | 'offer' | 'external';

export interface AdBanner {
  id: string;
  title: string;
  subtitle?: string;
  imageUrl: string;
  imagePath?: string;
  placement: BannerPlacement;
  linkType: BannerLinkType;
  linkValue?: string;
  active: boolean;
  displayOrder?: number;
  createdAt: string;
  updatedAt?: string;
}

