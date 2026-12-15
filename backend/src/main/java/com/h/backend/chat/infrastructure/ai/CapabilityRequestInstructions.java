package com.h.backend.chat.infrastructure.ai;

import com.h.backend.chat.application.capability.AgentPromptComposer;
import com.h.backend.chat.application.capability.CapabilityCatalog;
import dev.langchain4j.data.message.AiMessage;
import dev.langchain4j.data.message.ChatMessage;
import dev.langchain4j.data.message.SystemMessage;
import dev.langchain4j.data.message.ToolExecutionResultMessage;
import dev.langchain4j.model.chat.request.ChatRequest;

import java.util.ArrayList;
import java.util.List;

/** Request-only guidance follows the tools actually supplied by static and dynamic providers. */
public final class CapabilityRequestInstructions {
    private CapabilityRequestInstructions() {}

    public static ChatRequest apply(ChatRequest request) {
        request = withCompleteToolExchanges(request);
        var tools = request.toolSpecifications();
        if (tools == null || tools.isEmpty()) return request;
        var names = tools.stream().map(dev.langchain4j.agent.tool.ToolSpecification::name).toList();
        String instructions = AgentPromptComposer.capabilities(CapabilityCatalog.Runtime.STANDARD_CHAT,
                names, List.of("video", "document", "automation", "memory", "knowledge", "lightrag",
                        "visualization", "delivery-demo"));
        var messages = new ArrayList<>(request.messages());
        for (int i = 0; i < messages.size(); i++) {
            if (messages.get(i) instanceof SystemMessage system) {
                messages.set(i, SystemMessage.from(system.text() + "\n\n" + instructions));
                return request.toBuilder().messages(messages).build();
            }
        }
        messages.addFirst(SystemMessage.from(instructions));
        return request.toBuilder().messages(messages).build();
    }

    // A windowed history can start mid-exchange or retain a stray result after a valid one.
    // Filter the outgoing copy only: the memory store also sees in-flight tool calls.
    private static ChatRequest withCompleteToolExchanges(ChatRequest request) {
        var history = request.messages();
        var messages = new ArrayList<ChatMessage>(history.size());
        for (int i = 0; i < history.size(); i++) {
            var message = history.get(i);
            if (message instanceof ToolExecutionResultMessage) continue;
            messages.add(message);
            if (!(message instanceof AiMessage ai) || !ai.hasToolExecutionRequests()) continue;

            int start = messages.size() - 1;
            var pending = new ArrayList<String>();
            ai.toolExecutionRequests().forEach(call -> pending.add(call.id()));
            while (i + 1 < history.size() && history.get(i + 1) instanceof ToolExecutionResultMessage result) {
                if (pending.remove(result.id())) messages.add(result);
                i++;
            }
            if (!pending.isEmpty()) messages.subList(start, messages.size()).clear();
        }
        return messages.size() == history.size() ? request : request.toBuilder().messages(messages).build();
    }
}
