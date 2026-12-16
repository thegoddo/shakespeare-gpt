import torch
import torch.nn as nn
from torchtyping import TensorType

class GPT(nn.Module):

    def __init__(self, vocab_size: int, context_length: int, model_dim: int, num_blocks: int, num_heads: int):
        super().__init__()
        torch.manual_seed(0)
        self.word_embeddings = nn.Embedding(vocab_size, model_dim)
        self.position_embeddings = nn.Embedding(context_length, model_dim)
        self.transformer_blocks = nn.Sequential()
        for i in range(num_blocks):
            self.transformer_blocks.append(self.TransformerBlock(model_dim, num_heads))
        self.final_norm = nn.LayerNorm(model_dim)
        self.vocab_projection = nn.Linear(model_dim, vocab_size)

    def forward(self, context: TensorType[int]) -> TensorType[float]:
        # Token embeddings + positional embeddings
        embedded = self.word_embeddings(context)
        positions = torch.arange(context.shape[1], device=context.device)
        embedded = embedded + self.position_embeddings(positions)

        # Pass through N transformer blocks, then final LayerNorm
        output = self.final_norm(self.transformer_blocks(embedded))
        logits = self.vocab_projection(output)  # (B, T, vocab_size)

        # No rounding here: torch.round has zero gradient, so it would block training
        return logits

    class TransformerBlock(nn.Module):

        class MultiHeadedSelfAttention(nn.Module):
            # All heads computed at once: one (B, num_heads, T, head_size) tensor
            # instead of a Python loop over separate SingleHeadAttention modules.

            def __init__(self, model_dim: int, num_heads: int):
                super().__init__()
                self.num_heads = num_heads
                self.head_size = model_dim // num_heads
                self.key_gen = nn.Linear(model_dim, model_dim, bias=False)
                self.query_gen = nn.Linear(model_dim, model_dim, bias=False)
                self.value_gen = nn.Linear(model_dim, model_dim, bias=False)
                self.output_proj = nn.Linear(model_dim, model_dim, bias=False)

            def forward(self, embedded: TensorType[float]) -> TensorType[float]:
                B, T, D = embedded.shape

                # Project, then split the last dim into heads: (B, T, D) -> (B, num_heads, T, head_size)
                k = self.key_gen(embedded).view(B, T, self.num_heads, self.head_size).transpose(1, 2)
                q = self.query_gen(embedded).view(B, T, self.num_heads, self.head_size).transpose(1, 2)
                v = self.value_gen(embedded).view(B, T, self.num_heads, self.head_size).transpose(1, 2)

                scores = (q @ k.transpose(-2, -1)) / (self.head_size ** 0.5)  # (B, num_heads, T, T)

                lower_triangular = torch.tril(torch.ones(T, T, device=embedded.device))
                scores = scores.masked_fill(lower_triangular == 0, float('-inf'))
                scores = nn.functional.softmax(scores, dim=-1)

                # Merge heads back: (B, num_heads, T, head_size) -> (B, T, D), same as torch.cat of heads
                out = (scores @ v).transpose(1, 2).contiguous().view(B, T, D)
                return self.output_proj(out)

        class VanillaNeuralNetwork(nn.Module):

            def __init__(self, model_dim: int):
                super().__init__()
                self.up_projection = nn.Linear(model_dim, model_dim * 4)
                self.relu = nn.ReLU()
                self.down_projection = nn.Linear(model_dim * 4, model_dim)
                self.dropout = nn.Dropout(0.2) # using p = 0.2

            def forward(self, x: TensorType[float]) -> TensorType[float]:
                return self.dropout(self.down_projection(self.relu(self.up_projection(x))))

        def __init__(self, model_dim: int, num_heads: int):
            super().__init__()
            self.attention = self.MultiHeadedSelfAttention(model_dim, num_heads)
            self.linear_network = self.VanillaNeuralNetwork(model_dim)
            self.first_norm = nn.LayerNorm(model_dim)
            self.second_norm = nn.LayerNorm(model_dim)

        def forward(self, embedded: TensorType[float]) -> TensorType[float]:
            embedded = embedded + self.attention(self.first_norm(embedded)) # skip connection
            embedded = embedded + self.linear_network(self.second_norm(embedded)) # another skip connection
            return embedded