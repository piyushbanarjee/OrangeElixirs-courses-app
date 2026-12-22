import { Platform } from 'react-native';
import Purchases from 'react-native-purchases';
import { auth } from '../config/firebase';

const useTestStore = Boolean(__DEV__ && process.env.EXPO_PUBLIC_REVENUECAT_TEST_STORE_KEY);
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
    // Ignore logOut errors during sign-out cleanup.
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
  const products = await Purchases.getProducts([productId], Purchases.PRODUCT_CATEGORY.NON_SUBSCRIPTION);
  return products.find(product => product.identifier === productId) || null;
}

export async function purchasePackage(pkg) {
  if (!(await identifyPurchases()) || !pkg) throw new Error('Course checkout is unavailable.');
  const result = await Purchases.purchasePackage(pkg);
  return {
    customerInfo: result?.customerInfo || null,
    active: hasActiveEntitlement(result?.customerInfo),
  };
}

export async function purchasePass(product) {
  if (!(await identifyPurchases()) || product?.identifier !== productId) throw new Error('Course checkout is unavailable.');
  const result = await Purchases.purchaseStoreProduct(product);
  return {
    customerInfo: result?.customerInfo || null,
    active: hasActiveEntitlement(result?.customerInfo),
  };
}

export async function restorePurchases() {
  if (!(await identifyPurchases())) throw new Error('Course checkout is unavailable.');
  const customerInfo = await Purchases.restorePurchases();
  return {
    customerInfo,
    active: hasActiveEntitlement(customerInfo),
  };
}

export const restorePass = restorePurchases;
