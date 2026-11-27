/**
 * Ponto de extensão (NÃO implementado): módulo de crédito rural da INFINITEX RURAL.
 * O marketplace não concede nem intermedeia crédito. Este contrato apenas define como um módulo
 * futuro, operado pela instituição competente, poderá receber SINAIS AUTORIZADOS e devolver ofertas.
 * Requisitos antes de implementar: base legal/consentimento específico (LGPD), contrato com a instituição financeira,
 * parecer regulatório e isolamento total dos dados financeiros do marketplace. Ver docs/CREDITO-RURAL.md.
 */
export type CreditSignal = { organizationId: string; consentId: string; period: { from: string; to: string }; aggregates: { revenueCents: number; ordersCount: number } };
export type CreditOffer = { institution: string; productName: string; termsUrl: string };
export interface CreditProvider { readonly name: string; fetchOffers(signal: CreditSignal): Promise<CreditOffer[]>; }
export const creditModuleEnabled = () => false;
