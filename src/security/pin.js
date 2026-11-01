import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import { createPinStore } from './pinStore.mjs';

export const pinStore = createPinStore({
  storage: SecureStore,
  digest: (value) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value),
  randomSalt: () => Crypto.randomUUID(),
});
