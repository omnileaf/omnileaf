import { AndroidPhoneEitherWay } from "#lib/page/android-phone-either-way.svelte.ts";

/** Whether this window has backups, which Android phones do whichever way they are held and tablets do not yet. */
export class OffersBackups {
  readonly #phone = new AndroidPhoneEitherWay();

  get isOn(): boolean {
    return this.#phone.isOn;
  }
}
