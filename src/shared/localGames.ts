/** Programa que a pessoa pode adicionar. O token vale só nesta sessão; o caminho fica no processo principal. */
export interface AddCandidate { token: string; name: string }
export interface LocalDetails { name: string; /** Só o nome do arquivo. */ file: string; args: string; cover: boolean; found: boolean }
