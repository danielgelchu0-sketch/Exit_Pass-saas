export type PostAuthRoute = 'onboarding' | 'checkout' | 'home';

export function resolvePostAuthRoute(input: {
  readonly hasDiscipline: boolean;
  readonly returnToCheckout: boolean;
}): PostAuthRoute {
  if (!input.hasDiscipline) {
    return 'onboarding';
  }
  return input.returnToCheckout ? 'checkout' : 'home';
}
