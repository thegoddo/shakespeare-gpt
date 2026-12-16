
import torch
import torch.nn as nn
from typing import Tuple, Optional


class KVCache:
    def __init__(self):
        self.cache_k: Optional[torch.Tensor] = None
        self.cache_v: Optional[torch.Tensor] = None

    def update(
        self,
        new_k: torch.Tensor,
        new_v: torch.Tensor
    ) -> Tuple[torch.Tensor, torch.Tensor]:

        if self.cache_k is None:
            self.cache_k = new_k
            self.cache_v = new_v
        else:
            self.cache_k = torch.cat(
                [self.cache_k, new_k], dim=1
            )
            self.cache_v = torch.cat(
                [self.cache_v, new_v], dim=1
            )

        return self.cache_k, self.cache_v

    def clear(self):
        self.cache_k = None
        self.cache_v = None


class CachedAttention(nn.Module):
    def __init__(self, model_dim: int):
        super().__init__()
        torch.manual_seed(0)

        self.q_proj = nn.Linear(model_dim, model_dim, bias=False)
        self.k_proj = nn.Linear(model_dim, model_dim, bias=False)
        self.v_proj = nn.Linear(model_dim, model_dim, bias=False)

    def forward(
        self,
        x: torch.Tensor,
        kv_cache: Optional[KVCache] = None
    ) -> Tuple[torch.Tensor, KVCache]:

        # 1. Project the new input into Q, K and V
        q = self.q_proj(x)
        k = self.k_proj(x)
        v = self.v_proj(x)

        if kv_cache is None:
            kv_cache = KVCache()

        # 2. Remember how many tokens were already cached
        past_length = (
            0 if kv_cache.cache_k is None
            else kv_cache.cache_k.shape[1]
        )

        # 3. Append new K and V to the cache
        full_k, full_v = kv_cache.update(k, v)

        # 4. Calculate scaled dot-product attention scores
        scores = (
            q @ full_k.transpose(-2, -1)
        ) * (full_k.shape[-1] ** -0.5)

        # 5. Create causal mask
        query_length = q.shape[1]
        key_length = full_k.shape[1]

        query_positions = torch.arange(
            past_length,
            past_length + query_length,
            device=x.device
        )

        key_positions = torch.arange(
            key_length,
            device=x.device
        )

        # True means the key is in the future
        mask = (
            key_positions.unsqueeze(0)
            > query_positions.unsqueeze(1)
        )

        scores = scores.masked_fill(mask, float("-inf"))

        # 6. Softmax and weighted sum of values
        weights = torch.softmax(scores, dim=-1)
        output = weights @ full_v

        # 7. Return rounded output and updated cache
        return torch.round(output, decimals=4), kv_cache
