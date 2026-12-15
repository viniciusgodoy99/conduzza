import type { SupabaseClient } from "@supabase/supabase-js";

import type { AdAccountId } from "@/lib/domain/meta-anuncios";

// A conta de anuncios escolhida pelo "Conectar com a Meta" (rota de retorno e
// a escolha na tela). Pela SESSAO: a policy de meta_ads_account ja so deixa a
// gestao da clinica escrever. O upsert manda so a conta, entao o Pixel, o
// modo e o envio ficam como estao. Trocar a conta volta a leitura para "nao
// testada" (gatilho reiniciar_leitura_do_gasto_meta).

export async function gravarContaDeAnunciosDaMeta(
  supabase: SupabaseClient,
  entrada: { clinicId: string; userId: string; conta: AdAccountId },
): Promise<boolean> {
  const { error } = await supabase
    .from("meta_ads_account")
    .upsert(
      { clinic_id: entrada.clinicId, ad_account_id: entrada.conta },
      { onConflict: "clinic_id" },
    );
  if (error) {
    return false;
  }
  await supabase.from("audit_log").insert({
    clinic_id: entrada.clinicId,
    user_id: entrada.userId,
    action: "salvou_conta_meta",
    entity: "meta_ads_account",
    entity_id: entrada.clinicId,
  });
  return true;
}
