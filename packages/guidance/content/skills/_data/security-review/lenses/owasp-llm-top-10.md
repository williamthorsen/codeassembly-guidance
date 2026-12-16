---
standard: OWASP Top 10 for LLM Applications
edition: '2026'
source: https://genai.owasp.org/resource/owasp-genai-llm-top-10-2026/
label: OWASP Top 10 for LLM Applications 2026
prefix: LLM
---

# OWASP Top 10 for LLM Applications 2026 lens

The OWASP Top 10 for LLM Applications ranks the risks of applications that call large language models. Read each entry against the attack-surface map's calls to language models and its ingress of untrusted content: Most of these flaws sit in what reaches a prompt, and in what the application does with the output. An entry has `**CWEs:**` only for a category to which the standard's own framework mapping assigns a clear CWE.

## LLM01: Prompt Injection

**Look for:** Untrusted text that reaches a prompt and can change the model's instructions: user input concatenated into a system prompt, retrieved documents, web pages, emails, or tool results passed to the model without separation from the instructions, and a design that relies on the prompt alone to keep the model from following injected instructions.

**Where:** The map's calls to language models, traced back to every source of the prompt's content.

**CWEs:** CWE-1427

## LLM02: Sensitive Information Disclosure

**Look for:** Sensitive data that can reach the model or leave through its output: secrets or personal data in prompts, in fine-tuning data, or in retrieval indexes; output returned to a user who may not see the data that it draws on; and prompts and completions written to logs or sent to a third-party service without redaction. The pass also records where each model provider processes and stores prompt data: the region, the retention period, and whether the provider may use the data for training.

**Where:** Prompt assembly, retrieval queries and their access filters, logging of model traffic, and the configuration of each model provider, including the region, endpoint, and data-retention settings that decide where prompt data is processed and how long it is kept.

**CWEs:** CWE-200, CWE-359, CWE-532

## LLM03: Excessive Agency

**Look for:** A model that can act beyond what its task needs: tools with broader permissions than the task requires, actions with side effects taken without a person's confirmation, credentials of a privileged account given to the agent, and tool calls whose arguments the application does not validate.

**Where:** Tool and function definitions, the credentials that tools use, and the code that executes tool calls.

## LLM04: Supply Chain

**Look for:** A model, a dataset, an adapter, or a plugin that the application trusts without verifying it: model weights downloaded by a mutable name, a serialized model format that can run code on load, a dataset or an adapter from an unvetted source, and a plugin or an MCP server installed without review.

**Where:** Model and dataset loading code, model registries and their pins, and plugin or tool-server configuration.

**CWEs:** CWE-494, CWE-829

## LLM05: Data and Model Poisoning

**Look for:** A path by which an attacker can shape what the model learns or retrieves: training, fine-tuning, or feedback data accepted from users without review, a retrieval index that ingests content anyone can write, and an embedding pipeline that does not record the source of each document.

**Where:** Data-ingestion pipelines, feedback loops that feed training, and the writers of each retrieval index.

## LLM06: Unbounded Consumption

**Look for:** Model use that an attacker can drive up without limit: requests without a rate limit or a quota per user, prompts or contexts without a size limit, agent loops without a cap on steps or tokens, and retries without a ceiling.

**Where:** The entry points that lead to a model call, agent loops, and the configuration of each provider's limits.

**CWEs:** CWE-400, CWE-770

## LLM07: Misinformation

**Look for:** Model output that the application presents or acts on as fact without a check: generated answers shown without their sources, generated code, commands, or package names used without validation, and decisions with real consequences taken on the model's word alone.

**Where:** The code that reads model output and the interfaces that present it.

## LLM08: Hidden Context Exposure

**Look for:** Context that the application treats as hidden but that a user can extract: system prompts that contain secrets, internal rules, or access logic; hidden instructions or tool descriptions that reveal internal systems; and a security decision that depends on the user not learning the prompt.

**Where:** System prompts, tool descriptions, and any security control implemented as text in a prompt.

## LLM09: Vector and Embedding Weaknesses

**Look for:** A retrieval layer that leaks or mixes data: a vector store shared across tenants or permission levels without a filter on each query, embeddings stored without the access rules of their source documents, and retrieved content trusted as if the application had written it.

**Where:** Vector-store schemas and queries, the access filters on retrieval, and the ingestion code that writes embeddings.

## LLM10: Improper Output Handling

**Look for:** Model output passed to an interpreter or a renderer without validation or encoding: output rendered as HTML, output used in SQL, shell commands, or file paths, and output parsed as structured data and trusted without a schema check.

**Where:** Every consumer of model output, traced to the sinks that it reaches.

**CWEs:** CWE-79, CWE-116, CWE-1426
