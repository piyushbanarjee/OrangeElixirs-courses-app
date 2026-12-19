import { Platform } from 'react-native';
import Purchases from 'react-native-purchases';
import { auth } from '../config/firebase';

const apiKey = Platform.select({
  ios: process.env.EXPO_PUBLIC_REVENUECAT_APPLE_KEY,
  android: process.env.EXPO_PUBLIC_REVENUECAT_GOOGLE_KEY,
});
const productId = Platform.select({
  ios: process.env.EXPO_PUBLIC_APPLE_PASS_PRODUCT_ID,
  android: process.env.EXPO_PUBLIC_GOOGLE_PASS_PRODUCT_ID,
});

async function identify() {
  const uid = auth.currentUser?.uid;
  if (!uid || !apiKey || !productId) return null;
  if (!(await Purchases.isConfigured())) Purchases.configure({ apiKey, appUserID: uid });
  if (await Purchases.getAppUserID() !== uid) await Purchases.logIn(uid);
  if (auth.currentUser?.uid !== uid) throw new Error('Your account changed. Reopen the course.');
  return uid;
}

export async function fetchPass() {
  if (!await identify()) return null;
  const products = await Purchases.getProducts([productId], Purchases.PRODUCT_CATEGORY.NON_SUBSCRIPTION);
  return products.find(product => product.identifier === productId) || null;
}

export async function purchasePass(product) {
  if (!await identify() || product?.identifier !== productId) throw new Error('Course checkout is unavailable.');
  await Purchases.purchaseStoreProduct(product);
}

export async function restorePass() {
  if (!await identify()) throw new Error('Course checkout is unavailable.');
  await Purchases.restorePurchases();
}
