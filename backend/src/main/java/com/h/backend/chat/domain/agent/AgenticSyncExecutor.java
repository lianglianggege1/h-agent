package com.h.backend.chat.domain.agent;

import com.h.agent.observability.lifecycle.ObservationScope;
import com.h.agent.observability.semantic.SemanticContent;
import com.h.agent.observability.semantic.SemanticMessage;
import com.h.backend.chat.application.agui.ChatTurnOperation;
import com.h.backend.chat.interfaces.dto.AgentStepPayloadDto;
import com.h.capabilities.chat.interfaces.dto.ChatSessionMessageDto;
import com.h.backend.chat.interfaces.dto.ChatStreamEvent;
import com.h.backend.chat.application.AgentRunService;
import com.h.backend.memory.application.SuccessfulTurnCommitter;
import com.h.backend.chat.infrastructure.ai.plan.PlanExecutionAssistant;
import com.h.capabilities.memory.domain.MemoryInvocationContext;
import dev.langchain4j.agentic.scope.ResultWithAgenticScope;
import dev.langchain4j.invocation.InvocationParameters;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import reactor.core.publisher.FluxSink;

import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

@Slf4j
@Component
public class AgenticSyncExecutor implements ChatAgentExecutor {

    private final AgentRunService agentRunService;
    private final AgentStepEventBridge agentStepEventBridge;
    private final SuccessfulTurnCommitter successfulTurnCommitter;
    private final ConcurrentMap<Class<?>, Method> chatMethods = new ConcurrentHashMap<>();

    public AgenticSyncExecutor(
            AgentRunService agentRunService,
            AgentStepEventBridge agentStepEventBridge,
            SuccessfulTurnCommitter successfulTurnCommitter
    ) {
        this.agentRunService = agentRunService;
        this.agentStepEventBridge = agentStepEventBridge;
        this.successfulTurnCommitter = successfulTurnCommitter;
    }

    @Override
    public AgentRuntimeType runtimeType() {
        return AgentRuntimeType.AGENTIC_SYNC;
    }

    @Override
    public void execute(ChatAgentExecutionCommand command) {
        var cancellation = com.h.backend.chat.application.agui.ChatExecutionCancellation.from(command.sink());
        Thread executingThread = Thread.currentThread();
        if (cancellation != null) cancellation.onCancel(executingThread::interrupt);
        agentStepEventBridge.register(command.memoryId(), payload -> emitAgentStep(command, payload));
        agentStepEventBridge.registerExecution(command.memoryId(),
                event -> emitIfActive(command.sink(), event),
                () -> com.h.backend.chat.application.agui.ChatExecutionCancellation.check(command.sink()));
        try {
            // agent 调用链在当前线程同步执行；执行观测作用域把 Agent/Generation/Tool Span
            // 挂到本次运行。
            ResultWithAgenticScope<String> result;
            StringBuilder streamed = new StringBuilder();
            try (ObservationScope ignored = command.observation().scope()) {
                com.h.backend.chat.application.agui.ChatExecutionCancellation.check(command.sink());
                if (command.agent().agentBean() instanceof StreamingAgenticChat streaming) {
                    result = streaming.chatStreaming(command.memoryId(), command.userMessage(),
                            memoryInvocationContext(command).toInvocationParameters(), chunk -> {
                                com.h.backend.chat.application.agui.ChatExecutionCancellation.check(command.sink());
                                streamed.append(chunk);
                                emitIfActive(command.sink(), new ChatStreamEvent("chunk", chunk));
                            });
                } else {
                    result = executeSelectedAgent(command);
                }
            }
            com.h.backend.chat.application.agui.ChatExecutionCancellation.check(command.sink());
            String reply = result == null || result.result() == null ? "" : result.result();
            if (reply.isBlank()) {
                IllegalStateException error = new IllegalStateException("AI 未返回有效内容");
                agentRunService.failRun(command.runHandle().id(), error.getMessage());
                command.observation().fail(error);
                emitAndCompleteIfActive(command.sink(), new ChatStreamEvent("error", "AI 未返回有效内容"));
                return;
            }
            if (reply.startsWith(streamed.toString()) && streamed.length() < reply.length()) {
                emitIfActive(command.sink(), new ChatStreamEvent("chunk", reply.substring(streamed.length())));
            }
            // assistant message、run success 与 memory capture outbox 同一事务提交
            ChatSessionMessageDto assistantMessage = successfulTurnCommitter.commit(command, reply);
            command.observation().succeed(SemanticContent.ofMessages(
                    List.of(SemanticMessage.of("assistant", reply))));
            emitAndCompleteIfActive(command.sink(), new ChatStreamEvent("done", "", assistantMessage));
        } catch (Exception ex) {
            log.error("Error executing agentic chat", ex);
            agentRunService.failRun(command.runHandle().id(), ex.getMessage() == null
                    ? "AI 服务调用失败"
                    : ex.getMessage());
            command.observation().fail(ex);
            emitAndCompleteIfActive(command.sink(), new ChatStreamEvent("error", "AI 服务调用失败"));
        } finally {
            agentStepEventBridge.unregister(command.memoryId());
            command.onTerminal().run();
        }
    }

    private ResultWithAgenticScope<String> executeSelectedAgent(ChatAgentExecutionCommand command) {
        Object agentBean = command.agent().agentBean();
        Method chatMethod = chatMethods.computeIfAbsent(agentBean.getClass(),
                beanClass -> AgenticChatMethodResolver.requireChatMethod(agentBean));
        try {
            InvocationParameters parameters = memoryInvocationContext(command).toInvocationParameters();
            String message = command.userMessage();
            if (agentBean instanceof PlanExecutionAssistant) {
                parameters.put(com.h.capabilities.memory.application.AgentMemoryContext.KEY, AgentMemoryContexts.from(command));
                parameters.put(PlanExecutionAssistant.ATTACHMENTS, command.resources().stream()
                        .map(resource -> resource.fileName() + " (" + resource.id() + ")").toList());
                var operation = ChatTurnOperation.from(command.sink());
                if (operation != null && "continue".equals(operation.action())) message = "继续执行";
            }
            Object result = chatMethod.invoke(agentBean, command.memoryId(), message, parameters);
            if (result == null) {
                return null;
            }
            if (result instanceof ResultWithAgenticScope<?> scopedResult) {
                @SuppressWarnings("unchecked")
                ResultWithAgenticScope<String> typedResult = (ResultWithAgenticScope<String>) scopedResult;
                return typedResult;
            }
            throw new IllegalStateException("AGENTIC_SYNC agent chat method returned unsupported type: "
                    + result.getClass().getName());
        } catch (IllegalAccessException ex) {
            throw new IllegalStateException("Unable to access AGENTIC_SYNC agent chat method: "
                    + agentBean.getClass().getName(), ex);
        } catch (InvocationTargetException ex) {
            Throwable target = ex.getTargetException();
            if (target instanceof RuntimeException runtimeException) {
                throw runtimeException;
            }
            if (target instanceof Error error) {
                throw error;
            }
            throw new IllegalStateException("AGENTIC_SYNC agent chat method failed", target);
        }
    }

    private MemoryInvocationContext memoryInvocationContext(ChatAgentExecutionCommand command) {
        return new MemoryInvocationContext(
                command.userId(),
                command.agent().agentId(),
                command.rootSessionId(),
                command.runHandle().id(),
                command.sessionId(),
                command.resolvedPromptId()
        );
    }

    private void emitAgentStep(ChatAgentExecutionCommand command, AgentStepPayloadDto payload) {
        AgentStepPayloadDto enriched = new AgentStepPayloadDto(
                String.valueOf(command.runHandle().id()),
                command.agent().agentId(),
                payload.invocationId(),
                payload.nodeId(),
                payload.nodeName(),
                payload.topology(),
                payload.status(),
                payload.depth(),
                payload.sequence()
        );
        emitIfActive(
                command.sink(),
                new ChatStreamEvent("agent_step", "正在执行：" + payload.nodeName(), null, enriched)
        );
    }

    private void emitIfActive(FluxSink<ChatStreamEvent> sink, ChatStreamEvent event) {
        if (sink.isCancelled()) {
            return;
        }
        try {
            sink.next(event);
        } catch (RuntimeException ex) {
            log.debug("Skipping chat stream event after subscriber cancellation", ex);
        }
    }

    private void emitAndCompleteIfActive(FluxSink<ChatStreamEvent> sink, ChatStreamEvent event) {
        if (sink.isCancelled()) {
            return;
        }
        try {
            sink.next(event);
            sink.complete();
        } catch (RuntimeException ex) {
            log.debug("Skipping chat stream completion after subscriber cancellation", ex);
        }
    }
}
