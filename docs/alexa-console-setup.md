# Alexa developer console setup

The HTTPS backend can be healthy while the physical Echo still fails to invoke it. Alexa only sends an `IntentRequest` after the interaction model maps the spoken words to an intent.

## Invocation name

The interaction model uses the two-word invocation name:

`miss serendipity`

Say it naturally as “Miss Serendipity.” The honorific is intentionally part of the skill name, which helps distinguish the custom skill from Alexa's general handling of the word “serendipity.”

## Install the model

1. Open the Serendipity custom skill in the Alexa developer console.
2. Open **Build → Interaction Model → JSON Editor**.
3. Replace the editor contents with `docs/alexa-interaction-model.json`.
4. Click **Save Model**.
5. Click **Build Model** and wait for the full build to finish successfully.
6. Open **Endpoint** and confirm the default region points to:

   `https://voice.acrocatranch.com/api/alexa`

7. Open **Test** and set skill testing to **Development**.

## Deterministic test

In the simulator or on a device signed in to the same Amazon account, say:

`Alexa, ask Miss Serendipity to run a connection test.`

The exact response must be:

`Serendipity connection confirmed. The skill reached the home voice server.`

The dedicated `SerendipityConnectionTestIntent` makes this test independent of the open-ended query slot.

## Open-ended request format

`AMAZON.SearchQuery` requires a carrier phrase in every sample utterance. The supplied model therefore accepts requests such as:

- `Alexa, ask Miss Serendipity to handle turn butterflies on.`
- `Alexa, ask Miss Serendipity to process set the theme to synthwave.`
- `Alexa, ask Miss Serendipity to handle create an image of a robot fox.`

Alexa sends only the `{request}` slot value to the backend, so Serendipity Voice receives `turn butterflies on`, `set the theme to synthwave`, and so on.

Natural phrases without a carrier, such as `Alexa, ask Miss Serendipity to turn butterflies on`, need dedicated sample utterances/intents added to the interaction model. Backend parsing alone cannot make Alexa route phrases that its model did not recognize.

## Debugging

Use **Test → Alexa Simulator** and expand **Skill I/O**. Confirm:

- Request type is `IntentRequest`.
- Intent name is `SerendipityConnectionTestIntent` or `SerendipityRequestIntent`.
- For `SerendipityRequestIntent`, `request.intent.slots.request.value` contains the expected text.
- The endpoint response contains `version: "1.0"` and `response.outputSpeech.text`.

If Skill I/O shows no request to the endpoint, the issue is invocation/model/account selection rather than Traefik or the home server.
