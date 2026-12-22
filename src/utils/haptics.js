let hapticsProvider = null;

export function registerHapticsProvider(provider) {
  hapticsProvider = provider || null;
}

export async function triggerSelectionHaptic() {
  try {
    await hapticsProvider?.selectionAsync?.();
  } catch {
  }
}

export async function triggerSuccessHaptic() {
  try {
    const type = hapticsProvider?.NotificationFeedbackType?.Success;
    if (hapticsProvider?.notificationAsync && type) {
      await hapticsProvider.notificationAsync(type);
    }
  } catch {
  }
}

export async function triggerImpactHaptic() {
  try {
    const style = hapticsProvider?.ImpactFeedbackStyle?.Light;
    await hapticsProvider?.impactAsync?.(style);
  } catch {
  }
}
