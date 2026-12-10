// Tipos de arquivo que a clinica manda ao paciente pelo Atendimento (na hora
// ou agendado), e o teto de cada um.
//
// O teto NAO e preferencia: o corpo da Server Action e limitado pela
// plataforma, e um arquivo acima disso e recusado ANTES de chegar ao
// servidor, sem mensagem de erro util. Barrar no cliente e na action deixa o
// motivo explicito.
export const TETO_BYTES_DO_ARQUIVO = 3_800_000;

export const MIMES_ACEITOS: Record<
  string,
  "image" | "audio" | "document" | "video"
> = {
  "image/jpeg": "image",
  "image/png": "image",
  "image/webp": "image",
  "image/gif": "image",
  "audio/mpeg": "audio",
  "audio/mp4": "audio",
  "audio/ogg": "audio",
  "audio/webm": "audio",
  "video/mp4": "video",
  "application/pdf": "document",
};

/** A recusa pelo tamanho, com o tamanho do arquivo. */
export function recusaPeloTamanho(bytes: number): string {
  const mb = (bytes / 1_000_000).toFixed(1);
  return `O arquivo tem ${mb} MB e o limite é de 3,8 MB. Reduza o tamanho e tente de novo.`;
}

export const TIPO_NAO_ACEITO =
  "Este tipo de arquivo não pode ser enviado pelo WhatsApp.";
