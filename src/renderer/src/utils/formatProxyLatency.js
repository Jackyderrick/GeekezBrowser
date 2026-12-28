import { translateWithParams } from './translateWithParams';

export function formatProxyLatency(node, state) {
    if (state === 'ok') return translateWithParams('listUxProxyLatencyOk', { latency: Math.round(Number(node.latency)) });
    if (state === 'failed') return translateWithParams('listUxProxyLatencyFailed');
    if (state === 'untested') return translateWithParams('listUxProxyLatencyUntested');
    return '';
}
