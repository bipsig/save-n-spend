import { router } from "expo-router";

// A screen opened straight from a link has nothing behind it, and `router.back()` there does
// nothing at all.
export const goBackOrHome = (): void => {
  if (router.canGoBack()) router.back();
  else router.replace("/");
};
