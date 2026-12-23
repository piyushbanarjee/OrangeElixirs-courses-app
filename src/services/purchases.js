import { Platform } from 'react-native';
import Purchases from 'react-native-purchases';
import { auth } from '../config/firebase';
import { studentApi } from './studentApi';
import { classifyPurchaseError } from '../domain/purchaseErrors.mjs';

const useTestStore = Boolean(__DEV__ && process.env.EXPO_PUBLIC_APP_ENV !== 'production' && process.env.EXPO_PUBLIC_REVENUECAT_TEST_STORE_KEY);
const apiKey = (useTestStore && process.env.EXPO_PUBLIC_REVENUECAT_TEST_STORE_KEY) || Platform.select({
  ios: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY || process.env.EXPO_PUBLIC_REVENUECAT_APPLE_KEY,
  android: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY || process.env.EXPO_PUBLIC_REVENUECAT_GOOGLE_KEY,
});
const productId = (useTestStore && process.env.EXPO_PUBLIC_TEST_PASS_PRODUCT_ID) || Platform.select({
  ios: process.env.EXPO_PUBLIC_APPLE_PASS_PRODUCT_ID,
  android: process.env.EXPO_PUBLIC_GOOGLE_PASS_PRODUCT_ID,
});
const entitlementId = process.env.EXPO_PUBLIC_REVENUECAT_ENTITLEMENT_ID || '';

export async function identifyPurchases(targetUid = auth.currentUser?.uid) {
  if (!targetUid || !apiKey) return null;
  if (!(await Purchases.isConfigured())) {
    Purchases.configure({ apiKey, appUserID: targetUid });
  }
  if (await Purchases.getAppUserID() !== targetUid) {
    await Purchases.logIn(targetUid);
  }
  if (auth.currentUser && auth.currentUser.uid !== targetUid) {
    throw new Error('Your account changed. Reopen the course.');
  }
  return targetUid;
}

export async function resetPurchases() {
  if (!apiKey) return;
  try {
    if (await Purchases.isConfigured()) {
      const anonymous = await Purchases.isAnonymous?.();
      if (!anonymous) await Purchases.logOut();
    }
  } catch {
  }
}

export function hasActiveEntitlement(customerInfo) {
  const active = customerInfo?.entitlements?.active || {};
  if (entitlementId) return Boolean(active[entitlementId]);
  return Object.keys(active).length > 0;
}

export async function checkActiveEntitlement() {
  if (!(await identifyPurchases())) return false;
  const info = await Purchases.getCustomerInfo();
  return hasActiveEntitlement(info);
}

export async function syncPurchasesWithServer(courseId = 'orange-elixirs-course') {
  if (!auth.currentUser?.uid) return { synced: false, active: false, course: null };
  return studentApi('/purchases/sync', { courseId });
}

export async function syncEntitlementsSilently(courseId = 'orange-elixirs-course') {
  try {
    if (!(await identifyPurchases())) return { active: false, customerInfo: null };
    const customerInfo = await Purchases.getCustomerInfo();
    const storeActive = hasActiveEntitlement(customerInfo);
    if (storeActive) {
      const synced = await syncPurchasesWithServer(courseId).catch(() => null);
      if (synced?.active) return { customerInfo, active: true, course: synced.course || null };
    }
    return { customerInfo, active: storeActive };
  } catch {
    return { active: false, customerInfo: null };
  }
}

export async function fetchOfferings() {
  if (!(await identifyPurchases())) return { current: null, packages: [], primaryPackage: null };
  const offerings = await Purchases.getOfferings();
  const current = offerings?.current || null;
  const packages = Array.isArray(current?.availablePackages) ? current.availablePackages : [];
  const primaryPackage = productId
    ? (packages.find(pkg => pkg?.product?.identifier === productId) || null)
    : (packages[0] || null);
  return { current, packages, primaryPackage };
}

export async function fetchPass() {
  if (!(await identifyPurchases()) || !productId) return null;
  const subs = await Purchases.getProducts([productId], Purchases.PRODUCT_CATEGORY.SUBSCRIPTION).catch(() => []);
  const subscriptionMatch = subs.find(product => product.identifier === productId);
  if (subscriptionMatch) return subscriptionMatch;
  const nonSubs = await Purchases.getProducts([productId], Purchases.PRODUCT_CATEGORY.NON_SUBSCRIPTION).catch(() => []);
  return nonSubs.find(product => product.identifier === productId) || null;
}

export async function restorePurchases(courseId = 'orange-elixirs-course') {
  if (!(await identifyPurchases())) throw new Error('Course checkout is unavailable.');
  const customerInfo = await Purchases.restorePurchases();
  const storeActive = hasActiveEntitlement(customerInfo);
  const synced = await syncPurchasesWithServer(courseId).catch(() => null);
  return {
    customerInfo,
    active: Boolean(synced?.active || storeActive),
    synced: Boolean(synced?.synced),
    course: synced?.course || null,
  };
}

async function runStorePurchase(run) {
  try {
    const result = await run();
    return {
      customerInfo: result?.customerInfo || null,
      active: hasActiveEntitlement(result?.customerInfo),
      cancelled: false,
      pending: false,
    };
  } catch (err) {
    const classified = classifyPurchaseError(err);
    if (classified.kind === 'cancelled') {
      return { customerInfo: null, active: false, cancelled: true, pending: false, message: classified.message };
    }
    if (classified.kind === 'pending') {
      return { customerInfo: null, active: false, cancelled: false, pending: true, message: classified.message };
    }
    if (classified.kind === 'already_purchased') {
      const restored = await restorePurchases();
      return { ...restored, cancelled: false, pending: false, restored: true };
    }
    const wrapped = new Error(classified.message);
    wrapped.purchaseKind = classified.kind;
    throw wrapped;
  }
}

export async function purchasePackage(pkg) {
  if (!(await identifyPurchases()) || !pkg) throw new Error('Course checkout is unavailable.');
  return runStorePurchase(() => Purchases.purchasePackage(pkg));
}

export async function purchasePass(product) {
  if (!(await identifyPurchases()) || product?.identifier !== productId) throw new Error('Course checkout is unavailable.');
  return runStorePurchase(() => Purchases.purchaseStoreProduct(product));
}

export const restorePass = restorePurchases;
