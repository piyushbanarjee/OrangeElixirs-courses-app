# OrangeElixers Workspace Rules

## 🚫 React Native Modals and Keyboard Handling Rule
**CRITICAL**: NEVER use React Native's built-in `<KeyboardAvoidingView>` component inside of full-screen or transparent `<Modal>` overlays in this project.
*   **Why**: The internal layout animation engine of `<KeyboardAvoidingView>` gets permanently stuck on Android when the keyboard hides, causing persistent background padding gaps at the bottom of the screen. This has been manually fixed 3 times.
*   **The Enforced Standard**: You must always implement explicit state-driven `keyboardHeight` tracking via `Keyboard.addListener` (`keyboardWillShow`/`keyboardDidShow` and `keyboardWillHide`/`keyboardDidHide`) and manually apply `paddingBottom: keyboardHeight` to the outermost root `<View>` of the modal overlay. Never modify this architecture in `ForumScreen.js` or any other transparent modal.
